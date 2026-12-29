-- "Prompt Store.app": a stay-open applet around scripts/launcher.ts. `npm run app:install` fills in the __NAMES__.

property projectFolder : __ROOT__
property nodeBinary : __NODE__
property searchPath : __PATH__
property tsxLoader : __LOADER__
property launcherScript : __LAUNCHER__

on run
	startApp()
end run

-- Clicking the Dock icon or opening the app again.
on reopen
	startApp()
end reopen

on idle
	return 3600
end idle

on quit
	try
		do shell script launcherCommand("stop") & " >> .data/launcher.log 2>&1"
	end try
	continue quit
end quit

on launcherCommand(verb)
	return "cd " & quoted form of projectFolder & " && mkdir -p .data && test -x " & quoted form of nodeBinary & " && PATH=" & quoted form of searchPath & " " & quoted form of nodeBinary & " --import " & quoted form of tsxLoader & " " & quoted form of launcherScript & " " & verb
end launcherCommand

-- In the background, so the applet stays responsive; the launcher reports its own failures. Reading the script first
-- catches a refused folder permission (a project under Documents or Desktop), which it could not report itself.
on startApp()
	set refused to "osascript -e 'display alert \"Prompt Store\" message \"Cannot read the project folder. Allow it in System Settings, Privacy and Security, Files and Folders.\" as critical'"
	set startCommand to "if head -c 1 " & quoted form of launcherScript & " > /dev/null; then " & launcherCommand("start") & "; else " & refused & "; fi"
	try
		do shell script "cd " & quoted form of projectFolder & " && test -x " & quoted form of nodeBinary & " && mkdir -p .data && { { " & startCommand & "; } >> .data/launcher.log 2>&1 & }"
	on error
		display alert "Prompt Store" message "The project folder or Node has moved. Run npm run app:install again." as critical
	end try
end startApp
