const os = require("os");

function lowerWindowsInferencePriority(pid) {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid <= 0) return;
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Process may have exited early or OS denied priority adjustment.
  }
}

// Someone is waiting for these engines' short bursts, and below normal any busy
// program starved them: a 2 s clip took 6 s instead of 0.5 s.
function raiseWindowsInferencePriority(pid) {
  if (process.platform !== "win32" || !Number.isInteger(pid) || pid <= 0) return;
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
  } catch {
    // Process may have exited early or OS denied priority adjustment.
  }
}

module.exports = { lowerWindowsInferencePriority, raiseWindowsInferencePriority };
