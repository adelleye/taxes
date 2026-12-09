import { Download, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/Button";
import { plural, type Stage } from "@/components/progress";

interface NextStepProps {
  stage: Stage;
  mustFix: number;
  missingEvidence: number;
  busy: boolean;
  onUpload: () => void;
  onReview: () => void;
  onExport: () => void;
}

/** The one thing to do next, read straight off the stage. */
export function NextStep({ stage, mustFix, missingEvidence, busy, onUpload, onReview, onExport }: NextStepProps) {
  const evidence = `${plural(missingEvidence, "item")} ${missingEvidence === 1 ? "needs" : "need"} evidence`;
  const blockers = [mustFix > 0 ? plural(mustFix, "must-fix review item") : "", missingEvidence > 0 ? `${evidence} in the transactions table` : ""].filter(Boolean).join(" and ");
  const copy: Record<Stage, [title: string, text: string]> = {
    company: ["Complete company profile", "Enter the registered name, CAC/RC number and TIN so the statement review uses the right company context."],
    upload: ["Start with a bank statement", "Upload the CSV version of your bank statement. If your bank provides Excel or PDF, export it to CSV first."],
    review: ["Review your transactions", missingEvidence > 0 ? `Your bank statement is loaded and sorted. ${evidence} before this pack is ready for your accountant.` : "Your bank statement is loaded and sorted. Check the categories, then run the review."],
    rerun: ["Re-run review before download", "You changed the profile or transactions after the last review. Re-run it so the export uses the current categories and evidence."],
    blocked: ["Clear blockers to download", `Download is blocked by ${blockers}. Decisions update this pack immediately.`],
    ready: ["Download your pack", "The profile, transaction summary, review decisions and audit trail are ready for your accountant."]
  };
  const [title, text] = copy[stage];

  return (
    <section className="banner reveal" aria-labelledby="next-step-title">
      <div>
        <p className="banner-kicker">Next step</p>
        <h2 id="next-step-title">{title}</h2>
        <p>{text}</p>
      </div>
      <Action stage={stage} busy={busy} onUpload={onUpload} onReview={onReview} onExport={onExport} />
    </section>
  );
}

function Action({ stage, busy, onUpload, onReview, onExport }: Pick<NextStepProps, "stage" | "busy" | "onUpload" | "onReview" | "onExport">) {
  switch (stage) {
    case "company":
      return null;
    case "upload":
      return (
        <Button primary className="banner-cta" icon={<Upload size={16} aria-hidden="true" />} disabled={busy} onClick={onUpload}>
          {busy ? "Importing…" : "Upload bank statement"}
        </Button>
      );
    case "review":
    case "rerun":
    case "blocked":
      return (
        <Button primary className="banner-cta" icon={<RefreshCw size={16} aria-hidden="true" />} onClick={onReview}>
          Review and optimize
        </Button>
      );
    case "ready":
      return (
        <Button primary className="banner-cta" icon={<Download size={16} aria-hidden="true" />} onClick={onExport}>
          Go to export pack
        </Button>
      );
  }
}
