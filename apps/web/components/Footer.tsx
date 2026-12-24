import Link from "next/link";

const LINKS = [
  ["/verify", "Check a degree"],
  ["/how-it-works", "How it works"],
  ["/institutions", "Institutions"],
  ["/register", "For graduates"],
  ["/register/institution", "For institutions"],
  ["/employers", "For employers"],
  ["/privacy", "Privacy"],
  ["/login", "Sign in"],
];

export default function Footer() {
  return (
    <footer className="mt-auto border-t border-rule bg-paper text-[15px] text-soft">
      <div className="mx-auto box-content flex max-w-[1280px] flex-col gap-x-10 gap-y-4 px-[max(5vw,20px)] py-9 md:flex-row md:flex-wrap md:items-center">
        <span className="font-caslon text-2xl leading-none text-ink">Provenance</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-7">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className="inline-flex min-h-11 items-center hover:text-ink transition-colors">{label}</Link>
          ))}
        </nav>
        <p className="md:basis-full">Open source, MIT licence. The people on the home page are made up.</p>
      </div>
    </footer>
  );
}
