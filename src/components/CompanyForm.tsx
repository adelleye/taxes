"use client";

import { Checkbox } from "@base-ui-components/react/checkbox";
import { Check } from "lucide-react";
import { useState } from "react";
import { optionsOf, Select } from "@/components/ui/Select";
import { TURNOVER_BANDS, TURNOVER_LABELS, type Profile } from "@/domain/model";

type TextField = "legalName" | "rcNumber" | "taxId" | "state" | "industry";
type Toggle = "vatRegistered" | "hasEmployees" | "fixedAssetsUnder250m";

const TEXT_FIELDS: readonly { key: TextField; label: string; placeholder: string; autoComplete: string; required?: string }[] = [
  { key: "legalName", label: "Legal name", placeholder: "Adeleye Operations Limited", autoComplete: "organization", required: "Enter the company’s registered name." },
  { key: "rcNumber", label: "CAC / RC number", placeholder: "RC 2048123", autoComplete: "off", required: "Enter the CAC/RC number." },
  { key: "taxId", label: "Tax ID", placeholder: "TIN 01234567", autoComplete: "off", required: "Enter the Tax ID (TIN)." },
  { key: "state", label: "State", placeholder: "Lagos", autoComplete: "address-level1" },
  { key: "industry", label: "Industry", placeholder: "Technology services", autoComplete: "off" }
];

const TOGGLES: readonly { key: Toggle; label: string }[] = [
  { key: "vatRegistered", label: "VAT registered" },
  { key: "hasEmployees", label: "Has employees" },
  { key: "fixedAssetsUnder250m", label: "Fixed assets ≤ ₦250m" }
];

const TURNOVER_OPTIONS = optionsOf(TURNOVER_BANDS, TURNOVER_LABELS);

export function CompanyForm({ profile, onChange }: { profile: Profile; onChange: (profile: Profile) => void }) {
  const [touched, setTouched] = useState<ReadonlySet<TextField>>(new Set());

  return (
    <form className="panel panel-pad" onSubmit={(event) => { event.preventDefault(); }} noValidate>
      <div className="field-grid">
        {TEXT_FIELDS.map(({ key, label, placeholder, autoComplete, required }) => {
          const error = required !== undefined && touched.has(key) && profile[key].trim() === "";
          return (
            <div className="field" key={key}>
              <label className="field-label" htmlFor={key}>{label}</label>
              <input
                id={key}
                className="input"
                value={profile[key]}
                onChange={(event) => { onChange({ ...profile, [key]: event.target.value }); }}
                onBlur={() => { setTouched(new Set(touched).add(key)); }}
                autoComplete={autoComplete}
                placeholder={placeholder}
                spellCheck={false}
                required={required !== undefined}
                aria-invalid={error}
                aria-describedby={error ? `${key}-error` : undefined}
              />
              {error ? <p className="field-error" id={`${key}-error`}>{required}</p> : null}
            </div>
          );
        })}
        <div className="field">
          <span className="field-label">Turnover band</span>
          <Select className="select-input" label="Turnover band" value={profile.turnoverBand} options={TURNOVER_OPTIONS} onChange={(turnoverBand) => { onChange({ ...profile, turnoverBand }); }} />
        </div>
      </div>

      <div className="toggle-row">
        {TOGGLES.map(({ key, label }) => (
          <Checkbox.Root key={key} className="toggle" checked={profile[key]} onCheckedChange={(checked) => { onChange({ ...profile, [key]: checked }); }}>
            <span>{label}</span>
            <span className="check" aria-hidden="true">
              <Checkbox.Indicator keepMounted>
                <Check strokeWidth={3} />
              </Checkbox.Indicator>
            </span>
          </Checkbox.Root>
        ))}
      </div>

      <p className="form-foot">These details shape the review only — nothing is filed.</p>
    </form>
  );
}
