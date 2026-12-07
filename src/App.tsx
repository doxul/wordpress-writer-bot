import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCloudSync } from "@/hooks/useCloudSync";
import Index from "./pages/Index";
import CreatorWebsites from "./pages/CreatorWebsites";
import CreatorWebsite from "./pages/CreatorWebsite";

const queryClient = new QueryClient();

function AppWrapper({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  useCloudSync(user);
  return <>{children}</>;
}

function AppContent() {
  return (
    <AppWrapper>
      <Routes>
        <Route path="/" element={<Index />} />
        <Route path="/creator/websites" element={<CreatorWebsites />} />
        <Route path="/creator/websites/:siteId" element={<CreatorWebsite />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppWrapper>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
