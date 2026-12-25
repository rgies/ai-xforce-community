import Image from "next/image";
import mark from "@/components/portal-brand.png";

/** Galaxie-X im Portal: enger Ausschnitt des App-Icons, damit das X auch in 32px erkennbar bleibt. Der Name steht immer daneben. */
export function BrandMark({ size }: { size: number }) {
  return <Image src={mark} alt="" width={size} height={size} className="brand-mark" unoptimized />;
}
