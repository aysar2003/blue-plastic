import type { CSSProperties } from 'react'

import type { DocumentTemplate } from '@/lib/document-template'

/**
 * The lower block of an invoice or a bill: the company's accounts, written in
 * Settings → Templates. The layout is one of three, chosen there.
 */
export function DocumentAccountFooter({
  template,
  accent,
}: {
  template: DocumentTemplate
  accent: string
}) {
  const lines = template.banks.filter((bank) => bank.name || bank.account)
  const note = template.footerNote.trim()
  if (lines.length === 0 && !note) return null

  const title = template.footerTitle.trim() || 'Account'
  const layout = template.footerLayout

  const body = (
    <>
      <p
        className="text-[11px] font-extrabold uppercase tracking-[0.14em]"
        style={{ color: layout === 'band' ? '#ffffff' : accent }}
      >
        {title}
      </p>
      {lines.length > 0 ? (
        <dl className="mt-1.5 space-y-0">
          {lines.map((bank, index) => (
            <div
              key={`${bank.name}-${bank.account}`}
              className="flex justify-between gap-4 py-1.5 text-[#2a3642]"
              style={
                index < lines.length - 1
                  ? {
                      borderBottom: `1px dashed color-mix(in srgb, ${accent} 18%, #e4e9ef)`,
                    }
                  : undefined
              }
            >
              <dt>{bank.name}</dt>
              <dd className="tabular font-bold tracking-wide text-[#1a2330]">{bank.account}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {note ? (
        <p
          className="mt-2 whitespace-pre-wrap border-t pt-2 text-[12px] leading-snug text-[#6c757d]"
          style={{ borderColor: `color-mix(in srgb, ${accent} 20%, #e8eef3)` }}
        >
          {note}
        </p>
      ) : null}
    </>
  )

  if (layout === 'band') {
    return (
      <div className="mx-8 mb-2 rounded-md px-4 py-3 text-[12px] text-white" style={{ background: accent }}>
        {body}
      </div>
    )
  }

  if (layout === 'bottom') {
    return (
      <div
        className="mx-8 mb-2 rounded-md border px-3.5 py-3 text-[12px] text-[#3d4c5c]"
        style={frameStyle(accent)}
      >
        {body}
      </div>
    )
  }

  return (
    <div className="max-w-[18rem] rounded-md border px-3.5 py-3 text-[12px]" style={frameStyle(accent)}>
      {body}
    </div>
  )
}

function frameStyle(accent: string): CSSProperties {
  return {
    borderColor: `color-mix(in srgb, ${accent} 42%, #c5d0dc)`,
    background: `linear-gradient(165deg, color-mix(in srgb, ${accent} 10%, #ffffff) 0%, #ffffff 58%)`,
    boxShadow: `inset 3px 0 0 ${accent}`,
    printColorAdjust: 'exact',
    WebkitPrintColorAdjust: 'exact',
  }
}
