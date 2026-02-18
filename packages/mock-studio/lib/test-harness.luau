--[[
	test-harness.luau

	High-level API for testing Hub plugins with mock-studio.
	Eliminates ~141 lines of boilerplate per test file.

	Usage:
		local TestHarness = require("@mock-studio/test-harness")
		local env = TestHarness.create({ placeName = "TestPlace" })
		env.runtime:registerHandler({...}, handler)
		local ok, result = env:executeHandler("method", params)
]]

local roblox = require("@lune/roblox")
local fs = require("@lune/fs")
local process = require("@lune/process")
local task = require("@lune/task")

local MockRoblox = require("./mock-roblox")

local TestHarness = {}

-- ======== instanceRequire ========
-- Simulates Roblox's require(ModuleScript) in Lune:
-- reads Source, loadstring, executes, caches result.

local function createInstanceRequire(sharedGlobals: { [string]: any })
	local moduleCache: { [any]: any } = {}

	local function instanceRequire(target: any): any
		-- If it's a string (Lune path require), delegate to real require
		if type(target) == "string" then
			return require(target)
		end

		-- Must be an Instance (ModuleScript)
		if typeof(target) ~= "Instance" or not target:IsA("ModuleScript") then
			error("Attempted to require a non-ModuleScript: " .. tostring(target), 2)
		end

		-- Check cache
		if moduleCache[target] then
			return moduleCache[target]
		end

		-- Prevent circular requires
		moduleCache[target] = "__LOADING__"

		local source = (target :: any).Source :: string
		if not source or #source == 0 then
			error("ModuleScript has no Source: " .. target:GetFullName(), 2)
		end

		local chunk, err = loadstring(source, target:GetFullName())
		if not chunk then
			error("Failed to compile " .. target:GetFullName() .. ": " .. tostring(err), 2)
		end

		-- Each module gets its own env with `script` pointing to itself
		local moduleEnv = setmetatable({
			script = target,
			require = instanceRequire,
		}, { __index = sharedGlobals })

		setfenv(chunk, moduleEnv)
		local result = chunk()

		if result == nil then
			error("ModuleScript returned nil: " .. target:GetFullName(), 2)
		end

		moduleCache[target] = result
		return result
	end

	return instanceRequire
end

-- ======== Standard Globals ========
-- Comprehensive set needed by runtime and TestEZ modules.

local function createStdGlobals(): { [string]: any }
	return {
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
	}
end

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
	-- 1. Explicit path
	if explicit then
		if not fs.isFile(explicit) then
			error("Runtime not found at explicit path: " .. explicit, 3)
		end
		return explicit
	end

	-- 2. Monorepo: packages/runtime/src/init.lua
	local monorepo = process.cwd .. "/packages/runtime/src/init.lua"
	if fs.isFile(monorepo) then return monorepo end

	-- 3. Standalone project: runtime/init.lua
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

-- ======== Core: Load Runtime ========

local function loadRuntime(
	game: any,
	instanceRequireFn: (any) -> any,
	sharedGlobals: { [string]: any },
	runtimePath: string?
): (any, any) -- (Runtime, scriptInstance)
	local runtimeSrcPath = resolveRuntimePath(runtimePath)
	local runtimeSource = fs.readFile(runtimeSrcPath)

	local scriptInstance = roblox.Instance.new("ModuleScript")
	scriptInstance.Name = "__HubRuntime__"
	scriptInstance.Parent = game:GetService("ReplicatedStorage")

	local chunk = assert(loadstring(runtimeSource, "runtime/init.lua"))

	local stdGlobals = createStdGlobals()

	local env = setmetatable({
		game = game,
		script = scriptInstance,
		require = instanceRequireFn,
		task = task,
		Enum = Enum,
		Instance = roblox.Instance,
	}, {
		__index = function(_, k)
			return stdGlobals[k] or _G[k]
		end,
	}) :: any

	-- Populate sharedGlobals so child modules (loaded via instanceRequire) have access
	for k, v in pairs(stdGlobals) do
		sharedGlobals[k] = v
	end
	sharedGlobals.game = game
	sharedGlobals.task = task
	sharedGlobals.Enum = Enum
	sharedGlobals.Instance = roblox.Instance
	sharedGlobals.require = instanceRequireFn
	sharedGlobals._G = sharedGlobals -- TestEZ uses _G[key] for global state

	setfenv(chunk, env)
	local Runtime = chunk()
	assert(Runtime, "Runtime should not be nil")

	return Runtime, scriptInstance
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
	instanceRequire: (target: any) -> any,
	executeHandler: (self: TestEnv, method: string, params: { [string]: any }?) -> (boolean, any),
	call: (self: TestEnv, method: string, params: { [string]: any }?) -> any,
	createModuleScript: (self: TestEnv, name: string, source: string, parent: any?) -> any,
	createFolder: (self: TestEnv, name: string, parent: any?) -> any,
}

local function createEnv(game: any, runtime: any, controller: any, instanceRequireFn: (any) -> any): TestEnv
	local env = {
		game = game,
		runtime = runtime,
		controller = controller,
		instanceRequire = instanceRequireFn,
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
	Create a test environment with just the Runtime loaded.
	No external plugins.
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

	local sharedGlobals: { [string]: any } = setmetatable({}, { __index = _G })
	local instanceRequireFn = createInstanceRequire(sharedGlobals)

	local runtime = loadRuntime(game, instanceRequireFn, sharedGlobals, opts.runtimePath)

	return createEnv(game, runtime, controller, instanceRequireFn)
end

--[[
	Create a test environment and load a plugin from a .lua source file.
	For plugins without Wally dependencies.
]]
function TestHarness.createWithPlugin(pluginPath: string, options: CreateOptions?): TestEnv
	local env = TestHarness.create(options)

	local pluginSource = fs.readFile(pluginPath)

	-- Create a ModuleScript so the plugin gets proper `script` context
	local pluginModule = roblox.Instance.new("ModuleScript")
	pluginModule.Name = "TestPlugin"
	pluginModule.Source = pluginSource

	local runtimeScript = env.game:GetService("ReplicatedStorage"):FindFirstChild("__HubRuntime__")
	pluginModule.Parent = runtimeScript

	local pluginInit = env.instanceRequire(pluginModule)
	assert(type(pluginInit) == "function", "Plugin should return a function, got " .. type(pluginInit))
	pluginInit(env.runtime)

	return env
end

--[[
	Create a test environment and load a plugin from a built .rbxm file.
	For plugins with Wally dependencies (e.g., TestEZ).
]]
function TestHarness.createWithModel(rbxmPath: string, options: CreateOptions?): TestEnv
	if not fs.isFile(rbxmPath) then
		error("Built .rbxm not found: " .. rbxmPath, 2)
	end

	local env = TestHarness.create(options)

	local rbxmData = fs.readFile(rbxmPath)
	local pluginInstances = roblox.deserializeModel(rbxmData)
	local pluginModule = pluginInstances[1]
	assert(pluginModule and pluginModule:IsA("ModuleScript"), "Expected ModuleScript root in .rbxm")

	-- Parent under runtime script so it's discoverable
	local runtimeScript = env.game:GetService("ReplicatedStorage"):FindFirstChild("__HubRuntime__")
	pluginModule.Parent = runtimeScript

	-- Require and init the plugin (loads real dependencies like TestEZ via Packages)
	local pluginInit = env.instanceRequire(pluginModule)
	assert(type(pluginInit) == "function", "Plugin should return a function, got " .. type(pluginInit))
	pluginInit(env.runtime)

	return env
end

return TestHarness
