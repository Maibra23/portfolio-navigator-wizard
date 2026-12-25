import { AlertTriangle, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface ErrorWithRetryProps {
  message: string;
  onRetry: () => void;
  testId?: string;
}

/** Shown in place of figures that could not be calculated. */
export function ErrorWithRetry({ message, onRetry, testId }: ErrorWithRetryProps) {
  return (
    <Alert className="border-loss/40" data-testid={testId}>
      <AlertTriangle className="h-4 w-4 text-loss" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>{message}</span>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}
