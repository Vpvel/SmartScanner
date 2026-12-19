/**
 * App — root router for the SmartScanner enterprise frontend.
 * Process: wrap routes in AppProvider and AppLayout, map each sidebar
 * destination to its page component, including OCR review by document id.
 */
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppProvider, useAppContext } from "./context/AppContext";
import AppLayout from "./components/layout/AppLayout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import NewScan from "./pages/NewScan";
import OcrCameraCapture from "./pages/OcrCameraCapture";
import BatchScanning from "./pages/BatchScanning";
import OcrProcessing from "./pages/OcrProcessing";
import OcrReview from "./pages/OcrReview";
import DocumentLibrary from "./pages/DocumentLibrary";
import ManualEntry from "./pages/ManualEntry";
import SapFormat from "./pages/SapFormat";
import ValidationQueue from "./pages/ValidationQueue";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";

function ProtectedAppLayout() {
  const { is_authenticated } = useAppContext();
  const location_data = useLocation();

  if (!is_authenticated) {
    return <Navigate to="/login" state={{ from: location_data }} replace />;
  }

  return <AppLayout />;
}

function RestrictGateUserRoute({ children }) {
  const { is_gate_security } = useAppContext();
  if (is_gate_security) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<ProtectedAppLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="new-scan" element={<NewScan />} />
            <Route path="ocr-camera-capture" element={<OcrCameraCapture />} />
            <Route path="batch-scanning" element={<BatchScanning />} />
            <Route path="ocr-processing" element={<OcrProcessing />} />
            <Route path="ocr-review/:document_id" element={<OcrReview />} />
            <Route path="document-library" element={<DocumentLibrary />} />
            <Route path="manual-entry" element={<ManualEntry />} />
            <Route path="sap-format" element={<SapFormat />} />
            <Route path="validation-queue" element={<ValidationQueue />} />
            <Route
              path="reports"
              element={
                <RestrictGateUserRoute>
                  <Reports />
                </RestrictGateUserRoute>
              }
            />
            <Route
              path="settings"
              element={
                <RestrictGateUserRoute>
                  <Settings />
                </RestrictGateUserRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
