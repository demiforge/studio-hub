--[[
	test-harness.luau

	High-level API for testing Hub plugins with mock-studio.

	Usage:
		local TestHarness = require("@mock-studio/test-harness")
		local env = TestHarness.create({ placeName = "TestPlace" })
		local pluginInit = require("../src/init")
		pluginInit(env.runtime)
		local ok, result = env:executeHandler("method", params)
]]

local roblox = require("@lune/roblox")
local fs = require("@lune/fs")
local process = require("@lune/process")
local task = require("@lune/task")

local MockRoblox = require("./mock-roblox")

local TestHarness = {}

-- ======== Standard Globals ========
-- Lune's _G is empty; standard globals must be captured explicitly.

local STD_GLOBALS = {
	print = print, warn = warn, error = error,
	pcall = pcall, xpcall = xpcall, assert = assert,
	type = type, typeof = typeof,
	tostring = tostring, tonumber = tonumber,
	ipairs = ipairs, pairs = pairs, next = next,
	select = select, unpack = unpack,
	rawget = rawget, rawset = rawset, rawequal = rawequal,
	setmetatable = setmetatable, getmetatable = getmetatable,
	table = table, string = string, math = math, coroutine = coroutine, debug = debug,
	setfenv = setfenv, getfenv = getfenv, loadstring = loadstring,
	tick = os.clock,
	_G = _G,
}

-- ======== Service Mocks ========

local _serviceMocksInstalled = false

local function installServiceMocks()
	if _serviceMocksInstalled then return end
	_serviceMocksInstalled = true

	-- TestEZ's TextReporter uses TestService:Error() to report failures
	roblox.implementMethod("TestService", "Error", function(_self: any, message: string)
		warn("[TestService:Error]", message)
	end)
end

-- ======== Runtime Path Resolution ========

local function resolveRuntimePath(explicit: string?): string
	if explicit then
		if not fs.isFile(explicit) then
			error("Runtime not found at explicit path: " .. explicit, 3)
		end
		return explicit
	end

	local monorepo = process.cwd .. "/packages/runtime/src/init.lua"
	if fs.isFile(monorepo) then return monorepo end

	local standalone = process.cwd .. "/runtime/init.lua"
	if fs.isFile(standalone) then return standalone end

	error(
		"Runtime source not found. Searched:\n"
		.. "  " .. monorepo .. "\n"
		.. "  " .. standalone .. "\n"
		.. "Provide runtimePath in options or copy runtime/init.lua to your project.",
		3
	)
end

-- ======== Instance Require (internal, for runtime's plugin loading) ========

local function createInstanceRequire(): (any) -> any
	local cache: { [any]: any } = {}

	local function instanceRequire(target: any): any
		if type(target) == "string" then
			return require(target)
		end

		if typeof(target) ~= "Instance" or not target:IsA("ModuleScript") then
			error("Attempted to require a non-ModuleScript: " .. tostring(target), 2)
		end

		if cache[target] then return cache[target] end
		cache[target] = "__LOADING__"

		local source = (target :: any).Source :: string
		if not source or #source == 0 then
			error("ModuleScript has no Source: " .. target:GetFullName(), 2)
		end

		local chunk, compileErr = loadstring(source, target:GetFullName())
		if not chunk then
			error("Failed to compile " .. target:GetFullName() .. ": " .. tostring(compileErr), 2)
		end

		local moduleEnv = setmetatable({
			script = target,
			require = instanceRequire,
		}, { __index = STD_GLOBALS })
		setfenv(chunk, moduleEnv)
		local result = chunk()

		if result == nil then
			error("ModuleScript returned nil: " .. target:GetFullName(), 2)
		end

		cache[target] = result
		return result
	end

	return instanceRequire
end

-- ======== Core: Load Runtime ========

local function loadRuntime(game: any, runtimePath: string?): any
	local runtimeSrcPath = resolveRuntimePath(runtimePath)
	local runtimeSource = fs.readFile(runtimeSrcPath)

	local scriptInstance = roblox.Instance.new("ModuleScript")
	scriptInstance.Name = "__HubRuntime__"
	scriptInstance.Parent = game:GetService("ReplicatedStorage")

	local chunk = assert(loadstring(runtimeSource, "runtime/init.lua"))

	local instanceRequire = createInstanceRequire()

	local env = setmetatable({
		game = game,
		script = scriptInstance,
		require = instanceRequire,
		task = task,
		Enum = Enum,
		Instance = roblox.Instance,
	}, { __index = STD_GLOBALS }) :: any

	setfenv(chunk, env)
	local Runtime = chunk()
	assert(Runtime, "Runtime should not be nil")

	return Runtime
end

-- ======== Public API ========

export type CreateOptions = {
	placeName: string?,
	placeId: number?,
	gameId: number?,
	localPath: string?,
	runtimePath: string?,
}

export type TestEnv = {
	game: any,
	runtime: any,
	controller: any,
	executeHandler: (self: TestEnv, method: string, params: { [string]: any }?) -> (boolean, any),
	call: (self: TestEnv, method: string, params: { [string]: any }?) -> any,
	createModuleScript: (self: TestEnv, name: string, source: string, parent: any?) -> any,
	createFolder: (self: TestEnv, name: string, parent: any?) -> any,
}

local function createEnv(game: any, runtime: any, controller: any): TestEnv
	local env = {
		game = game,
		runtime = runtime,
		controller = controller,
	}

	function env:executeHandler(method: string, params: { [string]: any }?): (boolean, any)
		return runtime:executeHandler(method, params or {})
	end

	function env:call(method: string, params: { [string]: any }?): any
		return runtime:call(method, params)
	end

	function env:createModuleScript(name: string, source: string, parent: any?): any
		local mod = roblox.Instance.new("ModuleScript")
		mod.Name = name
		mod.Source = source
		if parent then
			mod.Parent = parent
		end
		return mod
	end

	function env:createFolder(name: string, parent: any?): any
		local folder = roblox.Instance.new("Folder")
		folder.Name = name
		if parent then
			folder.Parent = parent
		end
		return folder
	end

	return env :: TestEnv
end

--[[
	Create a test environment with Runtime loaded.
	Sets _G globals for path-based TestEZ modules.
	Load plugins via path-based require in test files.
]]
function TestHarness.create(options: CreateOptions?): TestEnv
	local opts = options or {}

	installServiceMocks()

	local game, controller = MockRoblox.create({
		placeName = opts.placeName,
		placeId = opts.placeId,
		gameId = opts.gameId,
		localPath = opts.localPath,
	})

	-- Set globals for path-based modules (TestEZ reporters, TestBootstrap, etc.)
	_G.game = game
	_G.Enum = Enum
	_G.Instance = roblox.Instance
	_G.task = task
	_G.tick = os.clock

	local runtime = loadRuntime(game, opts.runtimePath)

	return createEnv(game, runtime, controller)
end

return TestHarness
