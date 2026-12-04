"""Extract resume text in memory without keeping the uploaded document."""
from io import BytesIO
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from docx import Document
from pypdf import PdfReader

MAX_BYTES = 5 * 1024 * 1024
MAX_TEXT = 12000


def extract_resume(filename: str, data: bytes) -> str:
    if not data or len(data) > MAX_BYTES:
        raise ValueError('文件为空或超过 5 MB。')
    extension = Path(filename).suffix.lower()
    try:
        if extension == '.txt':
            text = data.decode('utf-8-sig')
        elif extension == '.pdf':
            if not data.startswith(b'%PDF-'):
                raise ValueError('文件不是有效的 PDF。')
            pdf = PdfReader(BytesIO(data))
            if pdf.is_encrypted:
                raise ValueError('暂不支持加密 PDF，请先移除密码。')
            if len(pdf.pages) > 30:
                raise ValueError('PDF 不能超过 30 页。')
            text = '\n'.join(page.extract_text() or '' for page in pdf.pages)
        elif extension == '.docx':
            with ZipFile(BytesIO(data)) as archive:
                if sum(info.file_size for info in archive.infolist()) > 30 * 1024 * 1024:
                    raise ValueError('DOCX 解压后过大。')
                if 'word/document.xml' not in archive.namelist():
                    raise ValueError('文件不是有效的 DOCX。')
            document = Document(BytesIO(data))
            lines = [paragraph.text for paragraph in document.paragraphs]
            for table in document.tables:
                for row in table.rows:
                    lines.append(' | '.join(cell.text for cell in row.cells))
            text = '\n'.join(lines)
        else:
            raise ValueError('仅支持 PDF、DOCX 和 UTF-8 TXT 文件。')
    except (UnicodeError, BadZipFile):
        raise ValueError('文件无法解析，请检查格式或编码。') from None
    except ValueError:
        raise
    except Exception:
        raise ValueError('文件解析失败，请检查文件是否损坏。') from None
    text = text.strip()
    if not text:
        raise ValueError('没有提取到文字；扫描件暂不支持 OCR。')
    if len(text) > MAX_TEXT:
        raise ValueError('简历文字超过 12000 字，请缩短后重新上传。')
    return text
