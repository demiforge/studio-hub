--!strict
--[[
	Execute Builtin Plugin
	Executes Lua code in Roblox Studio.
	- edit mode: loadstring (direct execution)
	- play mode: script injection (server or client, determined by context.target)
]]

return function(runtime)
	runtime:registerHandler({
		name = "execute",
		description = "Execute Lua code in Roblox Studio. Auto-adapts: edit mode uses loadstring, play mode uses script injection.",
		inputSchema = {
			type = "object",
			properties = {
				code = { type = "string", description = "Lua source code to execute", ["x-file"] = true },
			},
			required = { "code" },
		},
		context = "both",
		target = { "server", "client" },
	}, function(params, context)
		local HttpService = game:GetService("HttpService")
		local LogService = game:GetService("LogService")

		local code = params.code :: string
		-- Escape % in code for gsub replacement (% is special in Lua replacement strings)
		local codeForGsub = code:gsub("%%", "%%%%")
		local gameStateCtx = (context and context.gameState) or "edit"
		local target = context and context.target
		local debugMode = runtime.debugMode

		local function debugPrint(...)
			if debugMode then
				print("[HubRuntime:execute]", ...)
			end
		end

		debugPrint("Executing code, gameState:", gameStateCtx, "target:", tostring(target))

		local result = {
			success = false,
			result = nil,
			logs = { server = {} },
		}

		if gameStateCtx == "edit" then
			-- Direct execution via loadstring
			local MAX_LOGS = 1000
			local logs: { string } = {}

			local logConnection = LogService.MessageOut:Connect(function(message: string, messageType: Enum.MessageType)
				table.insert(logs, message)
				if #logs > MAX_LOGS then
					table.remove(logs, 1)
				end
			end)

			local success, execResult = pcall(function()
				local fn, compileErr = loadstring(code)
				if fn then
					return fn()
				else
					error("Failed to compile code: " .. tostring(compileErr))
				end
			end)

			-- Wait a few frames to let log events fire
			task.wait(0.1)
			logConnection:Disconnect()

			result.success = success
			result.logs.server = logs

			if success then
				if execResult ~= nil then
					local serializeSuccess = pcall(function()
						HttpService:JSONEncode(execResult)
					end)
					if serializeSuccess then
						result.result = execResult
					else
						result.result = tostring(execResult)
					end
				end
			else
				result.error = tostring(execResult)
			end
		else
			-- play mode: script injection via StudioTestService-like approach
			local ServerScriptService = game:GetService("ServerScriptService")
			local StarterPlayer = game:GetService("StarterPlayer")
			local StarterPlayerScripts = StarterPlayer:FindFirstChild("StarterPlayerScripts")

			-- Templates are children of the execute module
			local serverTemplate = script:FindFirstChild("server-runner")
			local clientTemplate = script:FindFirstChild("client-runner")

			if not target then
			result.error = "play mode requires target (server or client)"
			return result
		end
		local effectiveTarget = target

			if effectiveTarget == "client" then
				-- Client-side injection
				if not StarterPlayerScripts or not clientTemplate then
					result.error = "Client template or StarterPlayerScripts not found"
					return result
				end

				local clientScriptSource = clientTemplate.Source
					:gsub("{{CODE}}", codeForGsub)
					:gsub("{{DEBUG}}", tostring(debugMode))
					:gsub("{{TIMEOUT}}", "30")

				-- Cleanup existing
				local existing = StarterPlayerScripts:FindFirstChild("StudioHubTestRunner")
				if existing then existing:Destroy() end

				local clientScript = Instance.new("LocalScript")
				clientScript.Name = "StudioHubTestRunner"
				clientScript.Source = clientScriptSource
				clientScript.Parent = StarterPlayerScripts

				debugPrint("Client script injected")
				result.success = true
				result.result = "Client script injected"
			else
				-- Server-side injection
				if not serverTemplate then
					result.error = "Server template not found"
					return result
				end

				local serverScriptSource = serverTemplate.Source
					:gsub("{{CODE}}", codeForGsub)
					:gsub("{{DEBUG}}", tostring(debugMode))
					:gsub("{{TIMEOUT}}", "30")

				-- Cleanup existing
				local existing = ServerScriptService:FindFirstChild("StudioHubTestRunner")
				if existing then existing:Destroy() end

				local serverScript = Instance.new("Script")
				serverScript.Name = "StudioHubTestRunner"
				serverScript.Source = serverScriptSource
				serverScript.Parent = ServerScriptService

				debugPrint("Server script injected")
				result.success = true
				result.result = "Server script injected"
			end
		end

		debugPrint("Execution finished, success:", result.success)
		return result
	end)
end
