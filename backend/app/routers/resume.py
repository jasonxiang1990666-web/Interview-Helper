from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from ..auth import get_current_active_user
from ..resume_parser import MAX_BYTES, extract_resume

router = APIRouter()


@router.post('/parse')
async def parse_resume(file: UploadFile = File(...), _user=Depends(get_current_active_user)):
    try:
        data = await file.read(MAX_BYTES + 1)
        return {'text': extract_resume(file.filename or '', data)}
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    finally:
        await file.close()
