import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { utils, write } from '@e965/xlsx'

const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
function relationships(items) {
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    ${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${target}"/>`).join('')}
  </Relationships>`
}

function officeZip(main, type) {
  const zip = new JSZip()
  zip.file('_rels/.rels', relationships([['officeDocument', main]]))
  zip.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="xml" ContentType="application/xml"/>
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${type}.main+xml"/>
  </Types>`)
  return zip
}

export async function createOfficeFixtures(root) {
  const book = utils.book_new()
  for (const name of ['计划', '结果']) {
    utils.book_append_sheet(book, utils.aoa_to_sheet([[name + '数据', 321], ['进度', 42]]), name)
  }
  for (const filename of ['table.xlsx', 'legacy.xls', 'binary.xlsb', 'macros.xlsm', 'calc.ods']) {
    const bookType = path.extname(filename).slice(1)
    await writeFile(path.join(root, filename), write(book, { type: 'buffer', bookType }))
  }
  await writeFile(path.join(root, 'notes.tsv'), '编号\t备注\r\n0009\t甲,乙,丙')

  const doc = officeZip('word/document.xml', 'wordprocessingml.document')
  doc.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body><w:p><w:r><w:t>预览文档</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>
  </w:document>`)
  const document = await doc.generateAsync({ type: 'nodebuffer' })
  await writeFile(path.join(root, 'note.docx'), document)
  await writeFile(path.join(root, 'template.dotx'), document)

  const slides = officeZip('ppt/presentation.xml', 'presentationml.presentation')
  const ns = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${rel}"`
  slides.file('ppt/presentation.xml', `<p:presentation ${ns}>
    <p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>
    <p:sldSz cx="9144000" cy="6858000"/>
  </p:presentation>`)
  slides.file('ppt/_rels/presentation.xml.rels', relationships([['slide', 'slides/slide1.xml'], ['slide', 'slides/slide2.xml']]))
  for (const n of [1, 2]) {
    slides.file(`ppt/slides/slide${n}.xml`, `<p:sld ${ns}><p:cSld><p:spTree>
      <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="8000000" cy="1000000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="3200"/><a:t>项目研究摘要 ${n}</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree></p:cSld></p:sld>`)
  }
  await writeFile(path.join(root, '报告.pptx'), await slides.generateAsync({ type: 'nodebuffer' }))
}
