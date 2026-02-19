--!strict
--[[
	Server Runner Template
	用于 play 模式服务端脚本注入，执行用户代码并通过 EndTest 返回结果

	占位符:
	  {{CODE}} - 用户代码
	  {{DEBUG}} - 调试模式 (true/false)
	  {{TIMEOUT}} - 超时时间(秒)
]]

local StudioTestService = game:GetService("StudioTestService")
local HttpService = game:GetService("HttpService")
local ScriptContext = game:GetService("ScriptContext")

local DEBUG = {{DEBUG}}
local TIMEOUT = {{TIMEOUT}}

local function debugPrint(...)
	if DEBUG then
		print("[StudioHubTestRunner]", ...)
	end
end

debugPrint("Server script started!")

-- 结果数据
local serverError = nil
local serverResult = nil
local hasError = false
local codeFinished = false

-- 监听错误事件
local errorConnection
errorConnection = ScriptContext.Error:Connect(function(message, stackTrace, scriptInstance)
	if scriptInstance == script then
		debugPrint("Server error detected:", message)
		debugPrint("Stack trace:", stackTrace)
		serverError = {
			message = message,
			stackTrace = stackTrace
		}
		hasError = true
		codeFinished = true
	end
end)

debugPrint("Executing user code...")

-- 用 task.spawn 执行用户代码，错误不会中断主脚本
task.spawn(function()
	serverResult = (function()
{{CODE}}
	end)()
	codeFinished = true
end)

-- 等待代码执行完成（成功或出错）
local codeTimeout = TIMEOUT
local startCodeTime = tick()
while not codeFinished and (tick() - startCodeTime) < codeTimeout do
	task.wait(0.1)
end

if not codeFinished then
	debugPrint("User code timeout!")
	hasError = true
	serverError = { message = "Code execution timeout", stackTrace = "" }
end

debugPrint("User code finished, hasError:", hasError, "result type:", type(serverResult))

-- 断开错误监听
errorConnection:Disconnect()

-- 构建服务端结果
local serverResultData = {}
if not hasError then
	if serverResult ~= nil then
		local canSerialize = pcall(function()
			HttpService:JSONEncode(serverResult)
		end)
		if canSerialize then
			serverResultData.result = serverResult
		else
			serverResultData.result = tostring(serverResult)
		end
	end
end

-- 最终结果
local finalResult = {
	success = not hasError,
	result = serverResultData.result,
}

if hasError and serverError then
	finalResult.error = serverError.message .. "\n" .. (serverError.stackTrace or "")
end

debugPrint("Final result:", HttpService:JSONEncode(finalResult))
debugPrint("Calling EndTest...")
StudioTestService:EndTest(HttpService:JSONEncode(finalResult))
debugPrint("EndTest called!")
