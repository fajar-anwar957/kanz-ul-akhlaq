"""Minimal single-page PDF writer (no third-party deps)."""

from __future__ import annotations


def _escape(text: str) -> str:
    return (
        (text or "")
        .replace("\\", "\\\\")
        .replace("(", "\\(")
        .replace(")", "\\)")
    )


def lines_to_pdf(title: str, lines: list[str], *, page_width: int = 612, page_height: int = 792) -> bytes:
    """Build a simple multi-page PDF from plain text lines."""
    font_size = 11
    leading = 14
    margin = 48
    max_width_chars = 86

    wrapped: list[str] = [title, ""]
    for line in lines:
        text = (line or "").replace("\t", " ")
        while len(text) > max_width_chars:
            cut = text.rfind(" ", 0, max_width_chars)
            if cut < 20:
                cut = max_width_chars
            wrapped.append(text[:cut])
            text = text[cut:].lstrip()
        wrapped.append(text)

    usable = page_height - 2 * margin
    lines_per_page = max(1, usable // leading)
    pages: list[list[str]] = []
    for i in range(0, len(wrapped), lines_per_page):
        pages.append(wrapped[i : i + lines_per_page])
    if not pages:
        pages = [[title]]

    objects: list[bytes] = []
    # 1: catalog, 2: pages, then each page + content

    page_objs: list[int] = []
    content_objs: list[int] = []

    def add_obj(payload: bytes) -> int:
        objects.append(payload)
        return len(objects)

    # We'll assign numbers after building content streams
    content_streams: list[bytes] = []
    for page_lines in pages:
        y = page_height - margin
        parts = ["BT", "/F1 11 Tf", f"{margin} {y} Td", f"{leading} TL"]
        first = True
        for ln in page_lines:
            esc = _escape(ln)
            if first:
                parts.append(f"({esc}) Tj")
                first = False
            else:
                parts.append("T*")
                parts.append(f"({esc}) Tj")
        parts.append("ET")
        stream = "\n".join(parts).encode("latin-1", errors="replace")
        content_streams.append(stream)

    # Object layout:
    # 1 catalog
    # 2 pages node
    # 3 font
    # then pairs of page dict + content for each page
    font_obj = 3
    next_id = 4
    page_ids: list[int] = []
    content_ids: list[int] = []
    for _ in content_streams:
        page_ids.append(next_id)
        content_ids.append(next_id + 1)
        next_id += 2

    obj_map: dict[int, bytes] = {}
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    obj_map[1] = b"<< /Type /Catalog /Pages 2 0 R >>"
    obj_map[2] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()
    obj_map[3] = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"

    for pid, cid, stream in zip(page_ids, content_ids, content_streams):
        obj_map[pid] = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_width} {page_height}] "
            f"/Contents {cid} 0 R /Resources << /Font << /F1 {font_obj} 0 R >> >> >>"
        ).encode()
        obj_map[cid] = (
            f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream"
        )

    # Assemble PDF
    out = bytearray(b"%PDF-1.4\n")
    offsets = {0: 0}
    max_obj = max(obj_map)
    for i in range(1, max_obj + 1):
        offsets[i] = len(out)
        out.extend(f"{i} 0 obj\n".encode())
        out.extend(obj_map[i])
        out.extend(b"\nendobj\n")

    xref_pos = len(out)
    out.extend(f"xref\n0 {max_obj + 1}\n".encode())
    out.extend(b"0000000000 65535 f \n")
    for i in range(1, max_obj + 1):
        out.extend(f"{offsets[i]:010d} 00000 n \n".encode())
    out.extend(
        f"trailer\n<< /Size {max_obj + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    )
    return bytes(out)
