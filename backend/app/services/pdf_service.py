from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
import os
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from ..config import settings
from .financial_service import ZERO, calculate_monthly_financials, to_money

# Theme palette matching the reddish & clean grey web application
PRIMARY_BLUE = colors.HexColor("#B91C1C")
DARK_SLATE = colors.HexColor("#111827")
MUTED_SLATE = colors.HexColor("#4B5563")
LIGHT_BLUE_BG = colors.HexColor("#FEF2F2")
ROW_ALT_BG = colors.HexColor("#F9FAFB")
BORDER_COLOR = colors.HexColor("#D1D5DB")
POSITIVE_GREEN = colors.HexColor("#15803D")
NEGATIVE_RED = colors.HexColor("#DC2626")
TOTAL_BG = colors.HexColor("#E5E7EB")

LOGO_PATH = Path(__file__).resolve().parents[1] / "assets" / "logo.png"

_FONT_STATE: dict[str, str] | None = None


def _resolve_fonts() -> tuple[str, str, str]:
    """
    Register a Unicode TTF font supporting the INR '₹' glyph if available.
    Falls back cleanly to built-in Helvetica with 'Rs.' on minimal systems.
    """
    global _FONT_STATE
    if _FONT_STATE is not None:
        return (
            _FONT_STATE["regular"],
            _FONT_STATE["bold"],
            _FONT_STATE["currency"],
        )

    candidates = [
        ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
        ("C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf"),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ]
    for reg_path, bold_path in candidates:
        if os.path.exists(reg_path) and os.path.exists(bold_path):
            try:
                reg_font = TTFont("AppSans", reg_path)
                if 0x20B9 in reg_font.face.charWidths:
                    pdfmetrics.registerFont(reg_font)
                    pdfmetrics.registerFont(TTFont("AppSans-Bold", bold_path))
                    _FONT_STATE = {
                        "regular": "AppSans",
                        "bold": "AppSans-Bold",
                        "currency": "₹",
                    }
                    return "AppSans", "AppSans-Bold", "₹"
            except Exception:
                continue

    _FONT_STATE = {
        "regular": "Helvetica",
        "bold": "Helvetica-Bold",
        "currency": "Rs.",
    }
    return "Helvetica", "Helvetica-Bold", "Rs."


def format_inr(amount: Decimal | int | float, currency_symbol: str = "₹") -> str:
    """Format a monetary amount using Indian numbering grouping (e.g. ₹1,23,456.00)."""
    dec = to_money(amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    negative = dec < ZERO
    dec = abs(dec)

    whole_str, frac_str = f"{dec:.2f}".split(".")
    if len(whole_str) > 3:
        last_three = whole_str[-3:]
        rest = whole_str[:-3]
        groups = []
        while len(rest) > 2:
            groups.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.append(rest)
        grouped = ",".join(reversed(groups)) + "," + last_three
    else:
        grouped = whole_str

    prefix = f"-{currency_symbol}" if negative else currency_symbol
    return f"{prefix}{grouped}.{frac_str}"


class NumberedCanvas(canvas.Canvas):
    """Canvas that renders 'Page X of Y' and footer text on every page."""

    def __init__(self, *args, font_name: str = "Helvetica", period_label: str = "", **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []
        self._font_name = font_name
        self._period_label = period_label

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_page_footer(total_pages)
            super().showPage()
        super().save()

    def _draw_page_footer(self, total_pages: int):
        page_width, _ = self._pagesize
        self.saveState()
        self.setStrokeColor(BORDER_COLOR)
        self.setLineWidth(0.5)
        self.line(14 * mm, 13 * mm, page_width - 14 * mm, 13 * mm)

        self.setFont(self._font_name, 8)
        self.setFillColor(MUTED_SLATE)
        self.drawString(
            14 * mm,
            8.5 * mm,
            f"{settings.company_name} | Monthly Financial Report ({self._period_label})",
        )
        self.drawRightString(
            page_width - 14 * mm,
            8.5 * mm,
            f"Page {self._pageNumber} of {total_pages}",
        )
        self.restoreState()


def generate_monthly_pdf_report(
    db: Session,
    month: int,
    year: int,
    bus_id: int,
) -> tuple[bytes, str]:
    """
    Generate a formatted monthly financial PDF report for a single bus using the
    centralized calculation service so all figures match that bus's dashboard row.
    """
    data = calculate_monthly_financials(db=db, month=month, year=year, bus_id=bus_id)
    summary = data["summary"]
    daily_records = data["daily_records"]
    additional_expenses = data["additional_expenses"]
    selected_bus = data["selected_bus"]

    if selected_bus is None:
        raise ValueError("Selected bus was not found.")

    reg_font, bold_font, currency = _resolve_fonts()

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"Bus Financial Report - {summary.period_label}",
    )

    base_styles = getSampleStyleSheet()
    style_title = ParagraphStyle(
        "ReportTitle",
        parent=base_styles["Heading1"],
        fontName=bold_font,
        fontSize=16,
        leading=20,
        textColor=PRIMARY_BLUE,
        spaceAfter=2,
    )
    style_subtitle = ParagraphStyle(
        "ReportSubtitle",
        parent=base_styles["Normal"],
        fontName=reg_font,
        fontSize=9.5,
        leading=13,
        textColor=MUTED_SLATE,
        spaceAfter=8,
    )
    style_section = ParagraphStyle(
        "SectionHeader",
        parent=base_styles["Heading2"],
        fontName=bold_font,
        fontSize=11.5,
        leading=15,
        textColor=DARK_SLATE,
        spaceBefore=10,
        spaceAfter=5,
    )
    style_cell = ParagraphStyle(
        "TableCell",
        parent=base_styles["Normal"],
        fontName=reg_font,
        fontSize=8,
        leading=10.5,
        textColor=DARK_SLATE,
        alignment=TA_LEFT,
    )
    style_cell_right = ParagraphStyle(
        "TableCellRight",
        parent=style_cell,
        alignment=TA_RIGHT,
    )
    style_cell_bold = ParagraphStyle(
        "TableCellBold",
        parent=style_cell,
        fontName=bold_font,
    )
    style_cell_bold_right = ParagraphStyle(
        "TableCellBoldRight",
        parent=style_cell_bold,
        alignment=TA_RIGHT,
    )
    style_empty = ParagraphStyle(
        "EmptyNotice",
        parent=base_styles["Normal"],
        fontName=reg_font,
        fontSize=9,
        leading=13,
        textColor=MUTED_SLATE,
        spaceBefore=4,
        spaceAfter=8,
    )

    elements = []

    # 1. Header: Logo, Company Name, Report Period, and Selected Bus
    generated_str = datetime.now().strftime("%d-%b-%Y %I:%M %p")
    title_block = [
        Paragraph(settings.company_name, style_title),
        Paragraph(
            f"<b>Individual Bus Monthly Financial Report</b> &nbsp;|&nbsp; "
            f"Bus: <b>{selected_bus.bus_number}</b> &nbsp;|&nbsp; "
            f"Period: <b>{summary.period_label}</b> &nbsp;|&nbsp; "
            f"Generated: {generated_str}",
            style_subtitle,
        ),
    ]
    if LOGO_PATH.exists():
        logo_img = Image(str(LOGO_PATH), width=33 * mm, height=22 * mm, kind="proportional", mask="auto")
        header_table = Table(
            [[logo_img, title_block]],
            colWidths=[38 * mm, 231 * mm],
        )
        header_table.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 0),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(header_table)
    else:
        elements.extend(title_block)

    # 2. Bus Details Banner
    bus_info_table = Table(
        [
            [
                Paragraph("<b>Bus Number</b>", style_cell_bold),
                Paragraph(selected_bus.bus_number, style_cell),
                Paragraph("<b>Route</b>", style_cell_bold),
                Paragraph(selected_bus.route_name, style_cell),
                Paragraph("<b>Report Period</b>", style_cell_bold),
                Paragraph(summary.period_label, style_cell),
            ]
        ],
        colWidths=[28 * mm, 42 * mm, 18 * mm, 98 * mm, 30 * mm, 53 * mm],
    )
    bus_info_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BLUE_BG),
                ("BOX", (0, 0), (-1, -1), 0.75, PRIMARY_BLUE),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER_COLOR),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(bus_info_table)
    elements.append(Spacer(1, 6))

    # 3. Monthly Financial Summary Cards Table
    elements.append(Paragraph("Monthly Financial Summary", style_section))

    rem_color = POSITIVE_GREEN if summary.daily_remaining_total >= ZERO else NEGATIVE_RED
    collection_color = (
        POSITIVE_GREEN if summary.daily_remaining_collection_total >= ZERO else NEGATIVE_RED
    )
    summary_rows = [
        [
            "Total Amount",
            "Diesel + Salary + Other",
            "Total Amount Remaining",
            "Total GPay Amount",
            "Total Remaining Collection",
            "Additional Exp. / Net",
        ],
        [
            format_inr(summary.total_monthly_income, currency),
            format_inr(summary.total_daily_expenses, currency),
            format_inr(summary.daily_remaining_total, currency),
            format_inr(summary.total_gpay, currency),
            format_inr(summary.daily_remaining_collection_total, currency),
            format_inr(summary.final_monthly_balance, currency),
        ],
        [
            "Total daily collection",
            f"Diesel: {format_inr(summary.total_diesel, currency)} | Sal: {format_inr(summary.total_salary, currency)}\nOther: {format_inr(summary.total_other_expense, currency)}",
            "Total - (Diesel + Salary + Other + GPay)",
            "Online GPay received",
            "Total Amount Remaining\n+ Total GPay Amount",
            f"Addl. Exp: {format_inr(summary.total_additional_expenses, currency)}\nNet Remaining: {format_inr(summary.final_monthly_balance, currency)}",
        ],
    ]

    summary_table = Table(summary_rows, colWidths=[40 * mm, 46 * mm, 47 * mm, 41 * mm, 48 * mm, 47 * mm])
    summary_style = [
        ("BACKGROUND", (0, 0), (-1, 0), PRIMARY_BLUE),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), bold_font),
        ("FONTSIZE", (0, 0), (-1, 0), 8),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("FONTNAME", (0, 1), (-1, 1), bold_font),
        ("FONTSIZE", (0, 1), (-1, 1), 10.5),
        ("TEXTCOLOR", (0, 1), (0, 1), POSITIVE_GREEN),
        ("TEXTCOLOR", (1, 1), (1, 1), NEGATIVE_RED),
        ("TEXTCOLOR", (2, 1), (2, 1), rem_color),
        ("TEXTCOLOR", (3, 1), (3, 1), DARK_SLATE),
        ("TEXTCOLOR", (4, 1), (4, 1), collection_color),
        ("TEXTCOLOR", (5, 1), (5, 1), POSITIVE_GREEN if summary.final_monthly_balance >= ZERO else NEGATIVE_RED),
        ("BACKGROUND", (0, 1), (-1, 1), LIGHT_BLUE_BG),
        ("FONTNAME", (0, 2), (-1, 2), reg_font),
        ("FONTSIZE", (0, 2), (-1, 2), 7.2),
        ("TEXTCOLOR", (0, 2), (-1, 2), MUTED_SLATE),
        ("BACKGROUND", (0, 2), (-1, 2), colors.white),
        ("BOX", (0, 0), (-1, -1), 0.75, PRIMARY_BLUE),
        ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER_COLOR),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]
    summary_table.setStyle(TableStyle(summary_style))
    elements.append(summary_table)

    # 5. Daily Income and Daily Expense Table
    elements.append(Paragraph("Daily Amount, Diesel, Salary, Other, GPay, Remaining & Total Collection", style_section))
    if daily_records:
        daily_rows = [
            [
                "Date",
                "Bus / Route",
                "Total Amount",
                "Diesel",
                "Salary",
                "Other Exp.",
                "GPay Amount",
                "Total Amt. Remaining",
                "Total Rem. Coll.",
                "Remarks",
            ]
        ]
        tot_amount = ZERO
        tot_diesel = ZERO
        tot_salary = ZERO
        tot_other = ZERO
        tot_gpay = ZERO
        tot_remaining = ZERO
        tot_rem_collection = ZERO

        for r in daily_records:
            tot_amount += to_money(r.total_amount)
            tot_diesel += to_money(r.diesel_expense)
            tot_salary += to_money(r.salary_expense)
            tot_other += to_money(r.other_expense)
            tot_gpay += to_money(r.gpay_amount)
            tot_remaining += to_money(r.remaining_amount)
            tot_rem_collection += to_money(r.total_remaining_collection)

            daily_rows.append(
                [
                    r.income_date.strftime("%d-%m-%Y"),
                    Paragraph(f"<b>{r.bus_number}</b><br/>{r.route_name}", style_cell),
                    format_inr(r.total_amount, currency),
                    format_inr(r.diesel_expense, currency),
                    format_inr(r.salary_expense, currency),
                    format_inr(r.other_expense, currency),
                    format_inr(r.gpay_amount, currency),
                    format_inr(r.remaining_amount, currency),
                    format_inr(r.total_remaining_collection, currency),
                    Paragraph(r.remarks or "-", style_cell),
                ]
            )

        daily_rows.append(
            [
                Paragraph("TOTAL", style_cell_bold),
                Paragraph(f"{len(daily_records)} record(s)", style_cell_bold),
                format_inr(tot_amount, currency),
                format_inr(tot_diesel, currency),
                format_inr(tot_salary, currency),
                format_inr(tot_other, currency),
                format_inr(tot_gpay, currency),
                format_inr(tot_remaining, currency),
                format_inr(tot_rem_collection, currency),
                Paragraph("Remaining + GPay", style_cell_bold),
            ]
        )

        daily_table = Table(
            daily_rows,
            colWidths=[
                19 * mm,
                33 * mm,
                23 * mm,
                20 * mm,
                20 * mm,
                20 * mm,
                23 * mm,
                26 * mm,
                26 * mm,
                59 * mm,
            ],
            repeatRows=1,
        )
        daily_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PRIMARY_BLUE),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), bold_font),
                    ("FONTSIZE", (0, 0), (-1, 0), 7.6),
                    ("FONTNAME", (0, 1), (-1, -2), reg_font),
                    ("FONTSIZE", (0, 1), (-1, -1), 7.4),
                    ("ALIGN", (2, 0), (8, -1), "RIGHT"),
                    ("ALIGN", (0, 0), (1, -1), "LEFT"),
                    ("ALIGN", (9, 0), (9, -1), "LEFT"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, ROW_ALT_BG]),
                    ("BACKGROUND", (0, -1), (-1, -1), TOTAL_BG),
                    ("FONTNAME", (0, -1), (-1, -1), bold_font),
                    ("BOX", (0, 0), (-1, -1), 0.75, BORDER_COLOR),
                    ("INNERGRID", (0, 0), (-1, -1), 0.35, BORDER_COLOR),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 3),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                ]
            )
        )
        elements.append(daily_table)
    else:
        elements.append(Paragraph("No daily income records found for this period.", style_empty))

    # 6. Additional Expense Details Table
    elements.append(Paragraph("Additional Expense Details", style_section))
    if additional_expenses:
        addl_rows = [
            [
                "Date",
                "Bus / Scope",
                "Category",
                "Description",
                "Payment Details",
                "Amount",
                "Remarks",
            ]
        ]
        tot_addl = ZERO
        for exp in additional_expenses:
            tot_addl += to_money(exp.amount)
            scope_text = (
                "General Expense"
                if exp.is_general
                else f"{exp.bus_number} ({exp.route_name})"
            )
            addl_rows.append(
                [
                    exp.expense_date.strftime("%d-%m-%Y"),
                    Paragraph(scope_text, style_cell),
                    Paragraph(exp.expense_category, style_cell),
                    Paragraph(exp.description, style_cell),
                    Paragraph(exp.payment_details or "-", style_cell),
                    format_inr(exp.amount, currency),
                    Paragraph(exp.remarks or "-", style_cell),
                ]
            )

        addl_rows.append(
            [
                Paragraph("TOTAL", style_cell_bold),
                Paragraph(f"{len(additional_expenses)} expense(s)", style_cell_bold),
                "",
                "",
                "",
                format_inr(tot_addl, currency),
                "",
            ]
        )

        addl_table = Table(
            addl_rows,
            colWidths=[22 * mm, 44 * mm, 30 * mm, 64 * mm, 38 * mm, 29 * mm, 42 * mm],
            repeatRows=1,
        )
        addl_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), PRIMARY_BLUE),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), bold_font),
                    ("FONTSIZE", (0, 0), (-1, 0), 8),
                    ("FONTNAME", (0, 1), (-1, -2), reg_font),
                    ("FONTSIZE", (0, 1), (-1, -1), 7.8),
                    ("ALIGN", (5, 0), (5, -1), "RIGHT"),
                    ("ALIGN", (0, 0), (4, -1), "LEFT"),
                    ("ALIGN", (6, 0), (6, -1), "LEFT"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, ROW_ALT_BG]),
                    ("BACKGROUND", (0, -1), (-1, -1), TOTAL_BG),
                    ("FONTNAME", (0, -1), (-1, -1), bold_font),
                    ("BOX", (0, 0), (-1, -1), 0.75, BORDER_COLOR),
                    ("INNERGRID", (0, 0), (-1, -1), 0.35, BORDER_COLOR),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        elements.append(addl_table)
    else:
        elements.append(Paragraph("No additional expense records found for this period.", style_empty))

    doc.build(
        elements,
        canvasmaker=lambda *args, **kwargs: NumberedCanvas(
            *args,
            font_name=reg_font,
            period_label=summary.period_label,
            **kwargs,
        ),
    )

    bus_slug = selected_bus.bus_number.replace(" ", "_")
    filename = f"Bus_Financial_Report_{bus_slug}_{year}_{month:02d}.pdf"
    return buffer.getvalue(), filename
