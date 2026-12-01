import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { TickerInfo } from '@/components/TickerInfo';
import { AppShell } from '@/components/app/AppShell';
import { Button } from '@/components/ui/button';

const TickerInfoPage = () => {
  return (
    <AppShell
      nav={
        <Button asChild variant="ghost" size="sm">
          <Link to="/">
            <ArrowLeft className="h-4 w-4" />
            Back to wizard
          </Link>
        </Button>
      }
    >
      <TickerInfo />
    </AppShell>
  );
};

export default TickerInfoPage;
