import { AppLayout } from '@/components/layout/AppLayout';
import { SessionProvider } from '@/contexts/SessionContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { TransferProvider } from '@/contexts/TransferContext';
import { WorkspacePage } from '@/pages/WorkspacePage';

export default function App() {
  return (
    <ThemeProvider initial="dark">
      <SessionProvider>
        <TransferProvider>
          <AppLayout>
            <WorkspacePage />
          </AppLayout>
        </TransferProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}
