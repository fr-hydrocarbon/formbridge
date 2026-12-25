import { spawn } from "node:child_process";

/**
 * Asks the computer not to fall asleep while this script runs, the way a video player does. No
 * setting is changed, and it ends with the script. A sleeping computer would spoil a recording.
 */
export function stayAwake(): void {
  const windows = `Add-Type -Name Power -Namespace Film -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint state);'
while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { [void][Film.Power]::SetThreadExecutionState([uint32]2147483651); Start-Sleep 5 }`;
  const how: Partial<Record<NodeJS.Platform, readonly [string, readonly string[]]>> = {
    win32: ["powershell.exe", ["-NoProfile", "-EncodedCommand", Buffer.from(windows, "utf16le").toString("base64")]],
    darwin: ["caffeinate", ["-dis", "-w", String(process.pid)]],
  };
  const helps = how[process.platform];
  if (!helps) return;
  const helper = spawn(...helps, { stdio: "ignore", windowsHide: true });
  helper.on("error", () => console.log("Please make sure that this computer does not fall asleep."));
  helper.unref();
}
