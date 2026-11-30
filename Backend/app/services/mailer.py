"""Outbound email via the shared Gmail Workspace SMTP relay.

Stdlib-only (smtplib + email.mime) — no new dependency. Configured via the
SMTP_* settings in config.py / .env. Callers with an approved local sender can
opt into the host's loopback relay when external SMTP is unconfigured.
"""

import logging
import smtplib
import ssl
from email import encoders, policy
from email.mime.base import MIMEBase
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import parseaddr

from ..config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

# (filename, content, mime type) — e.g. ("report.csv", b"...", "text/csv")
Attachment = tuple[str, bytes, str]


def send_email(
    to: str | tuple[str, ...],
    subject: str,
    body: str,
    html: str | None = None,
    attachments: list[Attachment] | None = None,
    *,
    local_sender: str | None = None,
    inline_images: dict[str, bytes] | None = None,
) -> bool:
    """Send one email. Returns True when the relay accepts the message."""
    use_local_relay = not settings.smtp_host and local_sender is not None
    if not settings.smtp_host and not use_local_relay:
        logger.info("SMTP not configured — skipping email %r to %s", subject, to)
        return False

    sender = local_sender if use_local_relay else settings.smtp_from or settings.smtp_user
    alternative = MIMEMultipart("alternative")
    alternative.attach(MIMEText(body, "plain"))
    if html:
        html_part = MIMEText(html, "html", "utf-8")
        if inline_images:
            related = MIMEMultipart("related", type="text/html")
            related.attach(html_part)
            for content_id, content in inline_images.items():
                logo = MIMEImage(content, _subtype="png")
                logo.add_header("Content-ID", f"<{content_id}>")
                logo.add_header("Content-Disposition", "inline")
                related.attach(logo)
            alternative.attach(related)
        else:
            alternative.attach(html_part)

    if attachments:
        # mixed wraps the text alternatives plus the file parts.
        msg = MIMEMultipart("mixed")
        msg.attach(alternative)
        for filename, content, mime_type in attachments:
            maintype, _, subtype = mime_type.partition("/")
            part = MIMEBase(maintype or "application", subtype or "octet-stream")
            part.set_payload(content)
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", "attachment", filename=filename)
            msg.attach(part)
    else:
        msg = alternative

    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to if isinstance(to, str) else ", ".join(to)

    try:
        if use_local_relay:
            with smtplib.SMTP("127.0.0.1", 25, timeout=10) as server:
                server.ehlo_or_helo_if_needed()
                _deliver(server, msg, sender, to)
        elif settings.smtp_port == 465:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, context=ssl.create_default_context(), timeout=15) as server:
                server.login(settings.smtp_user, settings.smtp_password)
                _deliver(server, msg, sender, to)
        else:  # 587 (STARTTLS) — what the shared Gmail relay uses
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                server.starttls(context=ssl.create_default_context())
                server.login(settings.smtp_user, settings.smtp_password)
                _deliver(server, msg, sender, to)
        return True
    except Exception:
        logger.exception("Failed to send email %r to %s", subject, to)
        return False


def _deliver(server: smtplib.SMTP, message: MIMEMultipart, sender: str, to: str | tuple[str, ...]):
    if isinstance(to, str):
        server.send_message(message)
        return

    # SMTP can otherwise deliver to only a subset of recipients. Start DATA
    # after the relay accepts every reporting address in the envelope.
    sender_address = parseaddr(sender)[1]
    code, response = server.mail(sender_address)
    if code != 250:
        raise smtplib.SMTPSenderRefused(code, response, sender_address)
    for address in to:
        code, response = server.rcpt(address)
        if code not in (250, 251):
            raise smtplib.SMTPRecipientsRefused({address: (code, response)})
    code, response = server.data(message.as_bytes(policy=policy.SMTP))
    if code != 250:
        raise smtplib.SMTPDataError(code, response)
