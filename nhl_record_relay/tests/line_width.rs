use std::fs;
use std::path::Path;

const MAX: usize = 80;

fn check(dir: &Path, bad: &mut Vec<String>) {
    for entry in fs::read_dir(dir).expect("read_dir") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            check(&path, bad);
        } else if path.extension().is_some_and(|e| e == "rs") {
            let text = fs::read_to_string(&path).expect("read");
            for (n, line) in text.lines().enumerate() {
                let width = line.chars().count();
                if width > MAX {
                    bad.push(format!("{}:{} ({width})", path.display(), n + 1));
                }
            }
        }
    }
}

#[test]
fn lines_fit_80_columns() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut bad = Vec::new();
    check(&root.join("src"), &mut bad);
    check(&root.join("tests"), &mut bad);
    assert!(bad.is_empty(), "lines over {MAX}:\n{}", bad.join("\n"));
}
