import { useEffect, useState } from 'react';
import { InlineAlert } from './InlineAlert';
import type { Tone } from './tones';

type AllocationState = 'over' | 'none' | 'insufficient' | 'strategic-cash' | 'under' | 'near-full' | 'perfect' | null;

// Same thresholds and ordering as the original inline blocks in StockSelection
function getAllocationState(total: number): AllocationState {
  if (total > 100) return 'over';
  if (total === 0) return 'none';
  if (total < 85) return 'insufficient';
  if (total >= 85 && total < 90) {
    const cash = 100 - total;
    return cash >= 10 && cash <= 15 ? 'strategic-cash' : 'under';
  }
  if (total >= 90 && total < 100) return 'near-full';
  if (Math.abs(total - 100) < 0.1) return 'perfect';
  return null;
}

const encouragingTexts = (total: number) => {
  const cash = 100 - total;
  return [
    `Great job—you're confidently deployed ${total.toFixed(1)}% of your portfolio. Keeping ${cash.toFixed(1)}% in cash gives you flexibility for opportunities or unexpected needs.`,
    `Solid allocation! With ${total.toFixed(1)}% invested and ${cash.toFixed(1)}% in cash, you're well-positioned to act fast on opportunities while staying balanced.`,
    `You're nearly fully allocated. Reserving ${cash.toFixed(1)}% in cash means you're ready to seize chances when they arise, without overextending your investments.`,
  ];
};

interface AllocationStatusProps {
  totalAllocation: number;
  /** Only exactly 100% is valid (e.g. the Finalize builder): no "cash is fine" states */
  requireFull?: boolean;
  /** Message for the valid state in requireFull mode */
  readyText?: string;
  className?: string;
}

export function AllocationStatus({ totalAllocation, requireFull = false, readyText, className = 'mt-3' }: AllocationStatusProps) {
  const state = getAllocationState(totalAllocation);
  // Copy variant is picked once per state change (not on every render)
  const [variant, setVariant] = useState(() => Math.floor(Math.random() * 3));
  useEffect(() => {
    setVariant(Math.floor(Math.random() * 3));
  }, [state]);

  let tone: Tone;
  let title: string;
  let body: string;

  if (requireFull) {
    const ready = Math.abs(totalAllocation - 100) < 0.1;
    if (ready) {
      tone = 'gain';
      title = 'Allocation complete';
      body = readyText ?? 'Your weights sum to 100%.';
    } else if (totalAllocation > 100) {
      tone = 'warning';
      title = 'Over 100%';
      body = `Reduce allocation by ${(totalAllocation - 100).toFixed(1)}% to reach 100%`;
    } else {
      tone = 'info';
      title = 'Allocation incomplete';
      body = `Add ${(100 - totalAllocation).toFixed(1)}% to complete allocation`;
    }
    return (
      <InlineAlert tone={tone} title={title} className={className}>
        {body}
      </InlineAlert>
    );
  }

  switch (state) {
    case 'over':
      tone = 'loss';
      title = 'Over-Allocation Warning';
      body = 'Oops—your allocation exceeds 100%. Adjust the weights so your portfolio stays balanced.';
      break;
    case 'none':
      tone = 'info';
      title = 'No Allocations Yet';
      body = 'No allocations yet. Assign your weights so they sum to 100% before moving on.';
      break;
    case 'insufficient':
      tone = 'loss';
      title = 'Insufficient Allocation';
      body = `You need at least 85% allocation to proceed. Currently at ${totalAllocation.toFixed(1)}%. Increase your allocations or add more assets to continue.`;
      break;
    case 'strategic-cash':
    case 'near-full':
      tone = 'gain';
      title = 'Smart Allocation Strategy!';
      body = encouragingTexts(totalAllocation)[variant];
      break;
    case 'under':
      tone = 'warning';
      title = 'Under-Allocation Notice';
      body = "Heads-up: your allocations don't sum to 100%. You may want to allocate remaining funds or keep cash deliberately.";
      break;
    case 'perfect':
      tone = 'gain';
      title = 'Perfect Allocation!';
      body = "Great job! Your portfolio is perfectly balanced at 100%. You're ready to proceed.";
      break;
    default:
      return null;
  }

  return (
    <InlineAlert tone={tone} title={title} className={className}>
      {body}
    </InlineAlert>
  );
}
