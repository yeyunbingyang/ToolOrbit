import browserAutomation from "./browser-automation.js";
import workflowBuilder from "./workflow-builder.js";
import visualEngine from "./visual-engine.js";
import ed2kBatch from "./ed2k-batch.js";
import websiteCapture from "./website-capture.js";
import readingConnect from "./reading-connect.js";
import supjavFilter from "./supjav-filter.js";

// All plugin entry points are packaged locally and imported explicitly.
// Remote JavaScript or eval-based plugin loading is intentionally unsupported.
export const builtinPlugins = [
  browserAutomation,
  workflowBuilder,
  visualEngine,
  ed2kBatch,
  websiteCapture,
  readingConnect,
  supjavFilter
];
