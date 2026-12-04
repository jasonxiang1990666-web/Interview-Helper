import sys
import unittest
from io import BytesIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.resume_parser import MAX_BYTES, extract_resume
from docx import Document
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

class ResumeParserTests(unittest.TestCase):
    def test_txt_and_errors(self):
        self.assertEqual(extract_resume('resume.txt', 'Java 后端'.encode()), 'Java 后端')
        for name, data in [('x.txt', b'\xff'), ('x.pdf', b'no'), ('x.exe', b'no'), ('x.txt', b'a'*(MAX_BYTES+1)), ('x.txt', b'   ')]:
            with self.subTest(name=name), self.assertRaises(ValueError): extract_resume(name, data)
    def test_docx_including_tables(self):
        doc = Document(); doc.add_paragraph('Java 项目'); doc.add_table(rows=1, cols=1).cell(0,0).text = 'Oracle'
        stream=BytesIO(); doc.save(stream)
        result=extract_resume('x.docx', stream.getvalue())
        self.assertIn('Java 项目', result); self.assertIn('Oracle', result)
    def test_text_pdf(self):
        pdf = PdfWriter()
        page = pdf.add_blank_page(width=300, height=300)
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')})})})
        content = DecodedStreamObject()
        content.set_data(b'BT /F1 12 Tf 30 200 Td (Java Backend) Tj ET')
        page[NameObject('/Contents')] = pdf._add_object(content)
        stream = BytesIO(); pdf.write(stream)
        self.assertIn('Java Backend', extract_resume('x.pdf', stream.getvalue()))
    def test_reject_long_text(self):
        with self.assertRaises(ValueError): extract_resume('x.txt', b'a'*12001)

if __name__ == '__main__': unittest.main()
