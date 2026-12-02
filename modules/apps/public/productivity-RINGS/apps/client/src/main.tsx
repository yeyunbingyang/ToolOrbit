import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./workspace.css";
import "./gantt.css";
import { WorkspaceProvider } from "./workspace/useWorkspace";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WorkspaceProvider>
      <App />
    </WorkspaceProvider>
  </StrictMode>,
);
