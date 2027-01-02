import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { clock } from '#services/format'
import { type ExportInput, headerLines, paragraphs } from '#services/exporters/input'

/** Um documento do Word: título, data e os parágrafos da leitura. */
export async function exportDocx(input: ExportInput): Promise<Buffer> {
  const [title, ...subtitle] = headerLines(input)
  const document = new Document({
    title,
    creator: 'Escriba',
    sections: [
      {
        children: [
          new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
          ...subtitle.map(
            (line) => new Paragraph({ children: [new TextRun({ text: line, italics: true })] })
          ),
          new Paragraph({}),
          ...paragraphs(input).map(
            ({ startMs, text }) =>
              new Paragraph({
                spacing: { after: 160 },
                children: [
                  ...(input.timestamps
                    ? [new TextRun({ text: `${clock(startMs)}  `, color: '6B6B6B' })]
                    : []),
                  new TextRun(text),
                ],
              })
          ),
        ],
      },
    ],
  })
  return Packer.toBuffer(document)
}
