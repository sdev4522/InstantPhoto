//! Calibration test sheet made on the PC (tray "Test print" button): exact-size vector PDF, no photo.
//! 35×45 mm box + 10 mm square + 100 mm ruler, same as the phone's test sheet (printer-architecture.md §5).

const MM: f64 = 72.0 / 25.4;

pub fn test_sheet(paper: &str) -> Vec<u8> {
    let (w_mm, h_mm) = if paper == "a4" { (210.0, 297.0) } else { (101.6, 152.4) };
    let (w, h) = (w_mm * MM, h_mm * MM);
    let mut c = String::new();
    // PDF origin is bottom-left; place things from the top-left like the phone does.
    let y = |top_mm: f64| h - top_mm * MM;
    c.push_str("0 0 0 RG 0.6 w\n");
    // 35×45 photo box at 10 mm, 10 mm
    c.push_str(&format!("{:.3} {:.3} {:.3} {:.3} re S\n", 10.0 * MM, y(55.0), 35.0 * MM, 45.0 * MM));
    // 10 mm square
    c.push_str(&format!("{:.3} {:.3} {:.3} {:.3} re S\n", 55.0 * MM, y(20.0), 10.0 * MM, 10.0 * MM));
    // ruler 0..80 mm with 1 mm ticks
    let ry = y(70.0);
    c.push_str(&format!("{:.3} {:.3} m {:.3} {:.3} l S\n", 10.0 * MM, ry, 90.0 * MM, ry));
    for i in 0..=80 {
        let len = if i % 10 == 0 { 4.0 } else if i % 5 == 0 { 2.5 } else { 1.5 };
        let x = (10.0 + i as f64) * MM;
        c.push_str(&format!("{x:.3} {ry:.3} m {x:.3} {:.3} l S\n", ry - len * MM));
    }
    // corner crosses 5 mm from each edge
    for (cx, cy) in [(5.0, 5.0), (w_mm - 5.0, 5.0), (5.0, h_mm - 5.0), (w_mm - 5.0, h_mm - 5.0)] {
        let (x, yy) = (cx * MM, y(cy));
        c.push_str(&format!("{:.3} {yy:.3} m {:.3} {yy:.3} l S {x:.3} {:.3} m {x:.3} {:.3} l S\n", x - 3.0 * MM, x + 3.0 * MM, yy - 3.0 * MM, yy + 3.0 * MM));
    }
    c.push_str(&format!("BT /F1 9 Tf {:.3} {:.3} Td (TurantPhoto test 35x45 mm / 10 mm / ruler) Tj ET\n", 10.0 * MM, y(80.0)));

    let objs = [
        "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
        format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w:.2} {h:.2}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"),
        format!("<< /Length {} >>\nstream\n{}endstream", c.len(), c),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
    ];
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut offsets = vec![];
    for (i, o) in objs.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{}\nendobj\n", i + 1, o).as_bytes());
    }
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1).as_bytes());
    for off in offsets {
        out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objs.len() + 1).as_bytes());
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn exact_page_size() {
        let pdf = String::from_utf8(super::test_sheet("4x6")).unwrap();
        assert!(pdf.starts_with("%PDF-1.4"));
        assert!(pdf.contains("/MediaBox [0 0 288.00 432.00]"));
        assert!(pdf.contains("/PrintScaling /None"));
        let a4 = String::from_utf8(super::test_sheet("a4")).unwrap();
        assert!(a4.contains("/MediaBox [0 0 595.28 841.89]"));
    }
}
