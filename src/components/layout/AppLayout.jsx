/**
 * AppLayout — shell wrapping sidebar, header, and routed page content.
 * Process: manage mobile sidebar state and map routes to header titles.
 */
import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";

// Route path to human-readable page titles
const page_title_map = {
  "/": "Dashboard",
  "/new-scan": "New Scan",
  "/ocr-camera-capture": "OCR Camera Capture",
  "/batch-scanning": "Batch Scanning",
  "/ocr-processing": "OCR Processing",
  "/ocr-review": "OCR Review",
  "/document-library": "Document Library",
  "/manual-entry": "Manual Entry",
  "/sap-format": "Entry Screen",
  "/validation-queue": "Validation Queue",
  "/reports": "Reports & Analytics",
  "/settings": "Settings",
};

export default function AppLayout() {
  // Track mobile drawer visibility
  const [is_sidebar_open, set_is_sidebar_open] = useState(false);
  const location_data = useLocation();

  // Resolve title from exact path or OCR review dynamic route
  const page_title =
    page_title_map[location_data.pathname] ||
    (location_data.pathname.startsWith("/ocr-review") ? "OCR Review" : "SmartScanner");

  return (
    <div className="min-h-full bg-[var(--color_bg)]">
      <Sidebar is_open={is_sidebar_open} on_close={() => set_is_sidebar_open(false)} />
      <div className="min-w-0 overflow-x-hidden lg:pl-[260px]">
        <Header
          page_title={page_title}
          on_menu_click={() => set_is_sidebar_open(true)}
        />
        <main className="px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
