/**
 * main — React application bootstrap for SmartScanner.
 * Process: mount the App component into #root and load global styles.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
