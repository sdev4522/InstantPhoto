//! Reason codes → Hindi (pc-helper-build-spec.md §8.3). One table for phone + Helper:
//! the phone shows `message_hi` as-is and keeps the code only for logic.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reason {
    PrinterOffline,
    PrinterNotFound,
    HelperUnreachable,
    MediaEmpty,
    MediaJam,
    DoorOpen,
    InkLow,
    DriverFail,
    WrongPaper,
    SheetCorrupt,
    QueueFull,
    PrintTimeout,
    HelperUpdateNeeded,
    Unauthorized,
    PrintFailed,
    Paused,
    Interrupted,
    PairingLocked,
    TooManyPhones,
    BadPairingToken,
    BadRequest,
    NotFound,
    AlreadyPrinting,
    TooLarge,
}

impl Reason {
    pub fn code(self) -> &'static str {
        match self {
            Reason::PrinterOffline => "printer-offline",
            Reason::PrinterNotFound => "printer-not-found",
            Reason::HelperUnreachable => "helper-unreachable",
            Reason::MediaEmpty => "media-empty",
            Reason::MediaJam => "media-jam",
            Reason::DoorOpen => "door-open",
            Reason::InkLow => "ink-low",
            Reason::DriverFail => "driver-fail",
            Reason::WrongPaper => "wrong-paper",
            Reason::SheetCorrupt => "sheet-corrupt",
            Reason::QueueFull => "queue-full",
            Reason::PrintTimeout => "print-timeout",
            Reason::HelperUpdateNeeded => "helper-update-needed",
            Reason::Unauthorized => "unauthorized",
            Reason::PrintFailed => "print-failed",
            Reason::Paused => "paused",
            Reason::Interrupted => "interrupted",
            Reason::PairingLocked => "pairing-locked",
            Reason::TooManyPhones => "too-many-phones",
            Reason::BadPairingToken => "bad-pairing-token",
            Reason::BadRequest => "bad-request",
            Reason::NotFound => "not-found",
            Reason::AlreadyPrinting => "already-printing",
            Reason::TooLarge => "too-large",
        }
    }

    pub fn from_code(s: &str) -> Option<Reason> {
        ALL.iter().copied().find(|r| r.code() == s)
    }

    /// Operator-facing English text (Helper window, tray). `message_hi` stays in the API for older phones.
    pub fn message_en(self) -> &'static str {
        match self {
            Reason::PrinterOffline => "Printer is off or the cable is unplugged",
            Reason::PrinterNotFound => "The selected printer can't be found",
            Reason::HelperUnreachable => "Can't reach this computer",
            Reason::MediaEmpty => "Out of paper — load 4×6 photo paper",
            Reason::MediaJam => "Paper jam — gently pull the sheet out",
            Reason::DoorOpen => "Close the printer cover",
            Reason::InkLow => "Ink is low",
            Reason::DriverFail => "Printer driver problem",
            Reason::WrongPaper => "Wrong paper loaded",
            Reason::SheetCorrupt => "The photo file was damaged — send it again",
            Reason::QueueFull => "Too many prints waiting — give it a moment",
            Reason::PrintTimeout => "Printing is taking too long",
            Reason::HelperUpdateNeeded => "Update TurantPhoto Helper on this PC",
            Reason::Unauthorized => "Phone not connected — pair it again",
            Reason::PrintFailed => "Print failed — try again",
            Reason::Paused => "Printer is paused — resume it in Windows",
            Reason::Interrupted => "Helper stopped mid-print — check if the sheet came out",
            Reason::PairingLocked => "Too many wrong codes — try again in 5 minutes",
            Reason::TooManyPhones => "5 phones already connected — remove one first",
            Reason::BadPairingToken => "This QR has expired — show a new one",
            Reason::BadRequest => "Incomplete request — send again",
            Reason::NotFound => "Print job not found",
            Reason::AlreadyPrinting => "Already printing — can't cancel now",
            Reason::TooLarge => "File is too large",
        }
    }

    pub fn message_hi(self) -> &'static str {
        match self {
            Reason::PrinterOffline => "प्रिंटर बंद है या केबल निकला है, चेक करो",
            Reason::PrinterNotFound => "चुना हुआ प्रिंटर नहीं मिल रहा",
            Reason::HelperUnreachable => "कंप्यूटर से कनेक्ट नहीं हो रहा",
            Reason::MediaEmpty => "पेपर खत्म है, 4×6 पेपर डालो",
            Reason::MediaJam => "पेपर अटका है, प्रिंटर से आराम से निकालो",
            Reason::DoorOpen => "प्रिंटर का ढक्कन बंद करो",
            Reason::InkLow => "स्याही कम है",
            Reason::DriverFail => "प्रिंटर सेटिंग में दिक्कत है",
            Reason::WrongPaper => "गलत पेपर लगा है",
            Reason::SheetCorrupt => "फोटो फ़ाइल में दिक्कत आई, फिर भेजो",
            Reason::QueueFull => "बहुत प्रिंट लाइन में हैं, थोड़ा रुको",
            Reason::PrintTimeout => "प्रिंट में ज़्यादा समय लग रहा है",
            Reason::HelperUpdateNeeded => "कंप्यूटर वाला Helper अपडेट करो",
            Reason::Unauthorized => "फ़ोन फिर से जोड़ो, QR स्कैन करो",
            Reason::PrintFailed => "प्रिंट नहीं हुआ, दोबारा कोशिश करो",
            Reason::Paused => "प्रिंटर रुका (Pause) है, कंप्यूटर पर चालू करो",
            Reason::Interrupted => "Helper बीच में बंद हुआ — शीट छपी या नहीं देखो",
            Reason::PairingLocked => "बहुत बार गलत कोड, 5 मिनट बाद फिर कोशिश करो",
            Reason::TooManyPhones => "इस कंप्यूटर से 5 फ़ोन जुड़े हैं, पहले कोई एक हटाओ",
            Reason::BadPairingToken => "QR पुराना है, कंप्यूटर पर नया QR दिखाओ",
            Reason::BadRequest => "जानकारी अधूरी है, फिर भेजो",
            Reason::NotFound => "यह प्रिंट नहीं मिला",
            Reason::AlreadyPrinting => "प्रिंट शुरू हो चुका है, अब रद्द नहीं होगा",
            Reason::TooLarge => "फ़ाइल बहुत बड़ी है",
        }
    }

    /// Resume-possible problems put the job in `held`; the rest fail it (spec §8.2).
    pub fn is_holdable(self) -> bool {
        matches!(self, Reason::MediaEmpty | Reason::DoorOpen | Reason::Paused | Reason::PrinterOffline)
    }

    pub fn http_status(self) -> u16 {
        match self {
            Reason::Unauthorized => 401,
            Reason::BadPairingToken => 403,
            Reason::PrinterNotFound | Reason::NotFound => 404,
            Reason::AlreadyPrinting => 409,
            Reason::TooLarge => 413,
            Reason::SheetCorrupt | Reason::WrongPaper | Reason::BadRequest => 422,
            Reason::HelperUpdateNeeded => 426,
            Reason::QueueFull | Reason::PairingLocked => 429,
            Reason::TooManyPhones => 409,
            _ => 500,
        }
    }
}

const ALL: [Reason; 24] = [
    Reason::PrinterOffline, Reason::PrinterNotFound, Reason::HelperUnreachable, Reason::MediaEmpty, Reason::MediaJam,
    Reason::DoorOpen, Reason::InkLow, Reason::DriverFail, Reason::WrongPaper, Reason::SheetCorrupt, Reason::QueueFull,
    Reason::PrintTimeout, Reason::HelperUpdateNeeded, Reason::Unauthorized, Reason::PrintFailed, Reason::Paused,
    Reason::Interrupted, Reason::PairingLocked, Reason::TooManyPhones, Reason::BadPairingToken, Reason::BadRequest,
    Reason::NotFound, Reason::AlreadyPrinting, Reason::TooLarge,
];

/// Windows spooler / Get-Printer `PrinterStatus` words → reason. Order = severity.
pub fn from_printer_status(status: &str) -> Option<Reason> {
    let s = status.to_ascii_lowercase();
    if s.contains("paperjam") || s.contains("paper jam") { return Some(Reason::MediaJam); }
    if s.contains("paperout") || s.contains("paper out") || s.contains("paperproblem") { return Some(Reason::MediaEmpty); }
    if s.contains("dooropen") || s.contains("door open") { return Some(Reason::DoorOpen); }
    if s.contains("offline") || s.contains("notavailable") || s.contains("not available") { return Some(Reason::PrinterOffline); }
    if s.contains("paused") { return Some(Reason::Paused); }
    if s.contains("notoner") || s.contains("no toner") { return Some(Reason::InkLow); }
    if s.contains("error") || s.contains("userintervention") { return Some(Reason::PrintFailed); }
    None
}

pub fn is_low_ink(status: &str) -> bool {
    let s = status.to_ascii_lowercase();
    s.contains("tonerlow") || s.contains("toner low") || s.contains("inklow")
}

/// SumatraPDF exit codes (spec §6.1).
pub fn from_sumatra_exit(code: i32) -> Option<Reason> {
    match code {
        0 => None,
        4 => Some(Reason::PrinterNotFound),
        5 => Some(Reason::DriverFail),
        _ => Some(Reason::PrintFailed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_roundtrip_and_have_hindi() {
        for r in ALL {
            assert_eq!(Reason::from_code(r.code()), Some(r));
            assert!(!r.message_hi().is_empty());
            assert!(!r.message_en().is_empty());
        }
    }

    #[test]
    fn spooler_flags_map() {
        assert_eq!(from_printer_status("PaperOut"), Some(Reason::MediaEmpty));
        assert_eq!(from_printer_status("Error, PaperJam"), Some(Reason::MediaJam));
        assert_eq!(from_printer_status("Offline"), Some(Reason::PrinterOffline));
        assert_eq!(from_printer_status("Normal"), None);
        assert!(is_low_ink("TonerLow"));
        assert_eq!(from_sumatra_exit(4), Some(Reason::PrinterNotFound));
        assert_eq!(from_sumatra_exit(5), Some(Reason::DriverFail));
        assert_eq!(from_sumatra_exit(0), None);
        assert!(Reason::MediaEmpty.is_holdable() && !Reason::MediaJam.is_holdable());
    }
}
