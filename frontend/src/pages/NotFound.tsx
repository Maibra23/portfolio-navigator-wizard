import { Link, useLocation } from "react-router-dom";
import { AppShell } from "@/components/app/AppShell";
import { Button } from "@/components/ui/button";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <AppShell>
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="text-center">
          <p className="tabular text-sm font-medium text-muted-foreground mb-2">404</p>
          <h1 className="text-2xl font-semibold mb-2 text-foreground">Page not found</h1>
          <p className="text-sm text-muted-foreground mb-6">
            The address <code className="rounded bg-muted px-1 py-0.5 text-xs">{location.pathname}</code> does not exist.
          </p>
          <Button asChild>
            <Link to="/">Return to Home</Link>
          </Button>
        </div>
      </div>
    </AppShell>
  );
};

export default NotFound;
