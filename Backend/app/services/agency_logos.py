"""Bound and normalize uploaded company logos before storing them."""

from io import BytesIO

from fastapi import HTTPException, Request, Response
from PIL import Image, ImageOps

MAX_UPLOAD_BYTES = 1024 * 1024
MAX_DIMENSION = 4096
DISPLAY_SIZE = (256, 256)
FORMATS = ("PNG", "JPEG", "WEBP")


async def read_logo_upload(request: Request) -> bytearray:
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Choose a logo file of 1 MB or less.")
        body.extend(chunk)
    return body


def normalize_logo(body: bytearray) -> bytes:
    try:
        with Image.open(BytesIO(body), formats=FORMATS) as source:
            if max(source.size) > MAX_DIMENSION:
                raise HTTPException(422, "The logo must be at most 4096 pixels on each side.")
            source = ImageOps.exif_transpose(source).convert("RGBA")
            source.thumbnail(DISPLAY_SIZE)
            source.info.clear()
            output = BytesIO()
            source.save(output, "PNG")
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Choose a valid PNG, JPEG or WebP image.") from exc


def logo_response(png: bytes | None) -> Response:
    headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    if png is None:
        return Response(status_code=204, headers=headers)
    return Response(png, media_type="image/png", headers=headers)
