import Image from "next/image";

/**
 * The Chivita | Hollandia logo (200×51). Required on every page.
 * tone "auto": the normal logo, switching to the white version in the dark theme; "white": always white (dark surfaces).
 * Printouts always use the normal logo.
 */
export function Logo({ height = 36, className = "", tone = "auto" }: { height?: number; className?: string; tone?: "auto" | "white" }) {
  const width = Math.round((200 / 51) * height);
  if (tone === "white") {
    return (
      <>
        <Image src="/chivita-logo-white.png" alt="Chivita | Hollandia" width={width} height={height} priority className={`logo-white ${className}`} />
        <Image src="/chivita-logo.png" alt="" aria-hidden width={width} height={height} className={`logo-normal hidden ${className}`} />
      </>
    );
  }
  // a print-only logo ("hidden print:block") is the normal logo only
  if (/(^|\s)hidden(\s|$)/.test(className)) {
    return <Image src="/chivita-logo.png" alt="Chivita | Hollandia" width={width} height={height} priority className={className} />;
  }
  return (
    <>
      <Image src="/chivita-logo.png" alt="Chivita | Hollandia" width={width} height={height} priority className={`logo-normal dark:hidden ${className}`} />
      <Image src="/chivita-logo-white.png" alt="" aria-hidden width={width} height={height} className={`logo-white hidden dark:inline ${className}`} />
    </>
  );
}
