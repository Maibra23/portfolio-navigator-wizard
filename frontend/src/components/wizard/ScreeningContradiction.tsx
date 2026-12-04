import React from "react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { StepCardHeader } from "@/components/wizard/StepCardHeader";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HelpCircle } from "lucide-react";

export interface ScreeningContradictionProps {
  onKeepBeginner: () => void;
  onReviseKnowledge: () => void;
  className?: string;
}

const CONTENT = {
  message:
    "You indicated significant investment experience but beginner-level knowledge. Which better describes your situation?",
  keep: "I have experience but still consider myself a beginner",
  revise: "I know more than a beginner—let me update my answer",
} as const;

export const ScreeningContradiction: React.FC<ScreeningContradictionProps> = ({
  onKeepBeginner,
  onReviseKnowledge,
  className,
}) => {
  return (
    <Card
      role="dialog"
      aria-label="Clarify your profile"
      className={cn("w-full border border-border", className)}
    >
      <StepCardHeader
        icon={
          <div className="mx-auto w-12 h-12 bg-warning/10 rounded-full flex items-center justify-center">
            <HelpCircle className="h-6 w-6 text-warning" />
          </div>
        }
        title="Clarify your profile"
      />
      <CardContent className="text-center">
        <p className="text-muted-foreground text-sm leading-relaxed">
          {CONTENT.message}
        </p>
      </CardContent>
      <CardFooter className="flex flex-col gap-3 pt-2">
        <Button
          type="button"
          onClick={onKeepBeginner}
          variant="default"
          className="w-full bg-warning hover:bg-warning transition-colors"
        >
          {CONTENT.keep}
        </Button>
        <Button
          type="button"
          onClick={onReviseKnowledge}
          variant="outline"
          className="w-full border-warning/30 text-warning hover:bg-warning/10 transition-colors"
        >
          {CONTENT.revise}
        </Button>
      </CardFooter>
    </Card>
  );
};

/** Trigger: show contradiction prompt when experience is 6-10 or 10+ and knowledge is beginner. */
export function checkScreeningContradiction(
  experience: string | null,
  knowledge: string | null,
): boolean {
  const highExperience = experience === "6-10" || experience === "10+";
  const isBeginner = knowledge === "beginner";
  return Boolean(highExperience && isBeginner);
}
