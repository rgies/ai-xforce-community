import Image from "next/image";
import logo from "@/components/portal-brand.png";
import { brandLabel } from "@/lib/brand";

export function AuthBrand() {
  return <header className="auth-brand">
    <Image src={logo} alt="" width={56} height={56} unoptimized />
    <div>
      <div className="eyebrow">{brandLabel()}</div>
      <div className="auth-wordmark">AI-XForce</div>
    </div>
  </header>;
}
