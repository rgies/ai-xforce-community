import Image from "next/image";
import logo from "@/app/icon.png";

export function AuthBrand() {
  return <header className="auth-brand">
    <Image src={logo} alt="" width={56} height={56} unoptimized />
    <div>
      <div className="eyebrow">AI WORKFORCE</div>
      <div className="auth-wordmark">AI-XForce</div>
    </div>
  </header>;
}
