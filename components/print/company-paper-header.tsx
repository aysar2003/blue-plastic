/**
 * Company block on merchant papers (invoice, bill, delivery, ticket PDF/print):
 * logo or brand mark, company name, tax reg, TEL / EMAIL / ADDR.
 *
 * Use a <div>, not <header> — print CSS hides every <header> (the app bar).
 */
export function CompanyPaperHeader({
  company,
  logoSrc,
  brandMark,
  accent,
  taxRegistrationNumber,
  className,
}: {
  company: { name: string; phone?: string | null; email?: string | null; address?: string | null }
  logoSrc: string | null
  brandMark: string
  accent: string
  taxRegistrationNumber?: string | null
  className?: string
}) {
  return (
    <div className={`flex items-start justify-between gap-4 ${className ?? ''}`}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- auth-gated org logo API
          <img src={logoSrc} alt="" className="h-14 w-16 shrink-0 object-contain object-left" />
        ) : (
          <span
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md text-sm font-black tracking-wide text-white"
            style={{ background: accent }}
            aria-hidden
          >
            {brandMark}
          </span>
        )}
        <div className="min-w-0">
          <h1
            className="text-[1.65rem] font-black leading-tight tracking-tight sm:text-3xl sm:leading-none"
            style={{ color: accent }}
          >
            {company.name}
          </h1>
          {taxRegistrationNumber ? (
            <p className="mt-1 text-[11px] text-[#5C6B7A]">Tax reg. {taxRegistrationNumber}</p>
          ) : null}
        </div>
      </div>
      <div className="max-w-[42%] shrink-0 text-right text-[11px] leading-5 text-[#3d4c5c]">
        {company.phone ? <p>TEL: {company.phone}</p> : null}
        {company.email ? <p className="break-all">EMAIL: {company.email}</p> : null}
        {company.address ? <p>ADDR: {company.address}</p> : null}
      </div>
    </div>
  )
}
