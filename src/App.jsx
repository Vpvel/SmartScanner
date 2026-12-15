/**
 * App — root router for the SmartScanner enterprise frontend.
 * Process: wrap routes in AppProvider and AppLayout, map each sidebar
 * destination to its page component, including OCR review by document id.
 */
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppProvider } from "./context/AppContext";
import AppLayout from "./components/layout/AppLayout";
import Dashboard from "./pages/Dashboard";
import NewScan from "./pages/NewScan";
import BatchScanning from "./pages/BatchScanning";
import OcrProcessing from "./pages/OcrProcessing";
import OcrReview from "./pages/OcrReview";
import DocumentLibrary from "./pages/DocumentLibrary";
import ValidationQueue from "./pages/ValidationQueue";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="new-scan" element={<NewScan />} />
            <Route path="batch-scanning" element={<BatchScanning />} />
            <Route path="ocr-processing" element={<OcrProcessing />} />
            <Route path="ocr-review/:document_id" element={<OcrReview />} />
            <Route path="document-library" element={<DocumentLibrary />} />
            <Route path="validation-queue" element={<ValidationQueue />} />
            <Route path="reports" element={<Reports />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
