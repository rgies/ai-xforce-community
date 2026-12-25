import { BrandMark } from "@/components/brand-mark";
import { brandLabel } from "@/lib/brand";

export function AuthBrand({ label }: { label?: string }) {
  return <header className="auth-brand">
    <BrandMark size={56} />
    <div>
      <div className="eyebrow">{label ?? brandLabel()}</div>
      <div className="auth-wordmark">AI-XForce</div>
    </div>
  </header>;
}
