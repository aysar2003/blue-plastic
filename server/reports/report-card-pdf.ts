import { type DocumentTemplate } from '@/lib/document-template'
import { merchantAccent, merchantPdfLetterhead } from '@/lib/merchant-pdf'
import { buildTextPdf, PDF_PAGE, type PdfRow } from '@/lib/pdf-text'

export function renderReportCardPdf(input: {
  orgName: string
  orgAddress?: string[]
  orgPhone?: string | null
  orgEmail?: string | null
  studentName: string
  admissionNumber: string | null
  programName: string
  termName: string
  overallAverage: string
  overallHorn: string
  classRank: string | null
  attendanceRate: string
  classes: {
    className: string
    teacherName: string | null
    average: string
    horn: string
    rank: string | null
    subjects: {
      subjectName: string
      average: string
      horn: string
      rows: { name: string; score: string; max: string }[]
    }[]
  }[]
  template?: DocumentTemplate | null
}): Uint8Array {
  const rows: PdfRow[] = [
    ...merchantPdfLetterhead({
      orgName: input.orgName,
      orgAddress: input.orgAddress,
      orgPhone: input.orgPhone,
      orgEmail: input.orgEmail,
      accent: merchantAccent(input.template),
    }),
    { size: 12, runs: [{ text: 'Student report card', bold: true }] },
    {
      runs: [
        {
          text: input.admissionNumber
            ? `${input.studentName} · Adm ${input.admissionNumber}`
            : input.studentName,
          bold: true,
        },
      ],
    },
    {
      runs: [{ text: `${input.programName} · ${input.termName}` }],
      rule: true,
    },
    {
      runs: [
        {
          text: input.classRank
            ? `Overall ${input.overallAverage} (${input.overallHorn}) · Rank ${input.classRank}`
            : `Overall ${input.overallAverage} (${input.overallHorn})`,
        },
      ],
    },
    { runs: [{ text: `Attendance ${input.attendanceRate}` }], rule: true },
  ]

  for (const block of input.classes) {
    rows.push({
      runs: [
        {
          text: `${block.className}${block.teacherName ? ` · ${block.teacherName}` : ''}`,
          bold: true,
        },
      ],
    })
    rows.push({
      runs: [
        {
          text: block.rank
            ? `${block.average} (${block.horn}) · Rank ${block.rank}`
            : `${block.average} (${block.horn})`,
        },
      ],
    })
    for (const subject of block.subjects) {
      rows.push({
        runs: [
          { text: `  ${subject.subjectName}`, bold: true },
          {
            text: `${subject.average} ${subject.horn}`,
            align: 'right',
            x: PDF_PAGE.right,
          },
        ],
      })
      for (const row of subject.rows) {
        rows.push({
          runs: [
            { text: `    ${row.name}` },
            {
              text: `${row.score} / ${row.max}`,
              align: 'right',
              x: PDF_PAGE.right,
            },
          ],
        })
      }
    }
    rows.push({ runs: [{ text: '' }], rule: true })
  }

  return buildTextPdf(rows)
}
