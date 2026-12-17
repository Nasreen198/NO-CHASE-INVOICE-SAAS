import { Field, fieldClass, Input } from "./ui";
import { DIAL_CODES, splitPhone, toE164 } from "../lib/dialCodes";

export interface TypedPhone { iso: string; number: string }

/** One phone number: a country-code list and the number box. A number pasted with its own code picks the country itself. */
export function PhoneField({ id, label = "Contact number", hint, value, onChange, home }: {
  id: string; label?: string; hint?: string; value: TypedPhone; onChange: (v: TypedPhone) => void; home?: string | null;
}) {
  const bad = value.number.trim() !== "" && !toE164(value.iso, value.number);
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <div className="flex gap-2">
        <select aria-label="Country code" className={`${fieldClass.replace("w-full ", "")} w-[112px] shrink-0 sm:w-[150px]`} value={value.iso} onChange={(e) => onChange({ ...value, iso: e.target.value })}>
          {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
        </select>
        <Input id={id} className="min-w-0 flex-1" type="tel" inputMode="tel" autoComplete="off" maxLength={30} placeholder="98765 43210" value={value.number} aria-invalid={bad}
          onChange={(e) => {
            const v = e.target.value;
            const full = v.trim().startsWith("+") ? toE164(value.iso, v.trim()) : null;
            onChange(full ? splitPhone(full, home) : { ...value, number: v });
          }} />
      </div>
    </Field>
  );
}
