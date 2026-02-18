--!strict
--[[
	GetStudioInfo Builtin Plugin
	Returns current Roblox Studio environment information.
	Delegates to Runtime:getStudioInfo() for the canonical implementation.
]]

return function(runtime)
	runtime:registerHandler({
		name = "getStudioInfo",
		description = "Get current Roblox Studio environment information including place ID, place name, creator info, and local path.",
		inputSchema = {
			type = "object",
			properties = {},
		},
	}, function(_params)
		return runtime:getStudioInfo()
	end)
end
