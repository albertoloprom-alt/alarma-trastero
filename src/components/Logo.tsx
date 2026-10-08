import Image from "next/image";

/** Marca de la app: escudo con cerradura. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <Image
      src="/logo-mark.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="shrink-0 rounded-[24%]"
      style={{ width: size, height: size }}
      priority
    />
  );
}
