//! File entropy analysis and self-contained entropy graph rendering.
//!
//! Upstream renders the entropy graph with Plotly + Kaleido, which launches a
//! native helper binary. A Wasm module cannot spawn that helper, so this port
//! computes the same block entropy data (identical JSON shape) and draws the
//! graph onto an RGB pixel buffer, then encodes the PNG itself using
//! miniz_oxide (zlib) and crc32-v2. The block data, axes, title and range are
//! the same as upstream's Plotly layout.

use crate::common::read_input;
use entropy::shannon_entropy;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone)]
pub struct EntropyError;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct BlockEntropy {
    pub end: usize,
    pub start: usize,
    pub entropy: f32,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct FileEntropy {
    pub file: String,
    pub blocks: Vec<BlockEntropy>,
}

/// Splits the supplied data up into blocks and calculates the entropy of each block.
fn blocks(data: &[u8]) -> Vec<BlockEntropy> {
    const BLOCK_COUNT: usize = 2048;

    let mut offset: usize = 0;

    let block_size = if data.len() < BLOCK_COUNT {
        data.len()
    } else {
        data.len() / BLOCK_COUNT
    };

    let mut chunker = data.chunks(block_size);
    let mut entropy_blocks: Vec<BlockEntropy> = vec![];

    loop {
        match chunker.next() {
            None => break,
            Some(block_data) => {
                let mut block = BlockEntropy {
                    ..Default::default()
                };

                block.start = offset;
                block.entropy = shannon_entropy(block_data);
                block.end = block.start + block_data.len();

                offset = block.end;
                entropy_blocks.push(block);
            }
        }
    }

    entropy_blocks
}

pub fn plot(
    file_path: impl Into<String>,
    stdin: bool,
    out_file: Option<String>,
) -> Result<FileEntropy, EntropyError> {
    let target_file: String = file_path.into();
    let mut file_entropy = FileEntropy {
        file: target_file.clone(),
        ..Default::default()
    };

    // Read in the target file data
    if let Ok(file_data) = read_input(&target_file, stdin) {
        // Calculate the entropy of each file block
        file_entropy.blocks = blocks(&file_data);

        if let Some(out_file_name) = out_file {
            let png = render_entropy_png(&file_entropy, file_data.len());
            if std::fs::write(&out_file_name, png).is_err() {
                return Err(EntropyError);
            }
        }

        return Ok(file_entropy);
    }

    Err(EntropyError)
}

// ---------------------------------------------------------------------------
// Graph rendering (replaces Plotly + Kaleido)
// ---------------------------------------------------------------------------

const WIDTH: usize = 1024;
const HEIGHT: usize = 512;

const MARGIN_LEFT: usize = 78;
const MARGIN_RIGHT: usize = 28;
const MARGIN_TOP: usize = 58;
const MARGIN_BOTTOM: usize = 56;

const COLOR_BG: [u8; 3] = [255, 255, 255];
const COLOR_GRID: [u8; 3] = [229, 231, 235];
const COLOR_AXIS: [u8; 3] = [107, 114, 128];
const COLOR_TEXT: [u8; 3] = [31, 41, 55];
const COLOR_LINE: [u8; 3] = [37, 99, 235];
const COLOR_FILL: [u8; 3] = [219, 234, 254];

struct Canvas {
    pixels: Vec<u8>,
}

impl Canvas {
    fn new(width: usize, height: usize, color: [u8; 3]) -> Self {
        let mut pixels = vec![0u8; width * height * 3];
        for chunk in pixels.chunks_exact_mut(3) {
            chunk.copy_from_slice(&color);
        }
        Canvas { pixels }
    }

    fn set_pixel(&mut self, x: i64, y: i64, color: [u8; 3]) {
        if x < 0 || y < 0 || x >= WIDTH as i64 || y >= HEIGHT as i64 {
            return;
        }
        let idx = (y as usize * WIDTH + x as usize) * 3;
        self.pixels[idx] = color[0];
        self.pixels[idx + 1] = color[1];
        self.pixels[idx + 2] = color[2];
    }

    fn blend_pixel(&mut self, x: i64, y: i64, color: [u8; 3], alpha: u8) {
        if x < 0 || y < 0 || x >= WIDTH as i64 || y >= HEIGHT as i64 {
            return;
        }
        let a = alpha as u32;
        let inv = 255 - a;
        let idx = (y as usize * WIDTH + x as usize) * 3;
        for c in 0..3 {
            self.pixels[idx + c] =
                ((self.pixels[idx + c] as u32 * inv + color[c] as u32 * a) / 255) as u8;
        }
    }

    fn fill_rect(&mut self, x: i64, y: i64, w: i64, h: i64, color: [u8; 3]) {
        for yy in y..y + h {
            for xx in x..x + w {
                self.set_pixel(xx, yy, color);
            }
        }
    }

    fn blend_rect(&mut self, x: i64, y: i64, w: i64, h: i64, color: [u8; 3], alpha: u8) {
        for yy in y..y + h {
            for xx in x..x + w {
                self.blend_pixel(xx, yy, color, alpha);
            }
        }
    }

    fn line(&mut self, mut x0: i64, mut y0: i64, x1: i64, y1: i64, color: [u8; 3], thickness: i64) {
        // Bresenham with a square brush for an anti-alias-free but crisp stroke.
        let dx = (x1 - x0).abs();
        let sx = if x0 < x1 { 1 } else { -1 };
        let dy = -(y1 - y0).abs();
        let sy = if y0 < y1 { 1 } else { -1 };
        let mut err = dx + dy;
        let half = thickness / 2;
        loop {
            for oy in -half..=half {
                for ox in -half..=half {
                    self.set_pixel(x0 + ox, y0 + oy, color);
                }
            }
            if x0 == x1 && y0 == y1 {
                break;
            }
            let e2 = 2 * err;
            if e2 >= dy {
                err += dy;
                x0 += sx;
            }
            if e2 <= dx {
                err += dx;
                y0 += sy;
            }
        }
    }

    fn text(&mut self, x: i64, y: i64, text: &str, scale: i64, color: [u8; 3], bold: bool) {
        let mut cursor = x;
        for ch in text.chars() {
            let glyph = glyph_for(ch);
            for (row, bits) in glyph.iter().enumerate() {
                for col in 0..5 {
                    if bits & (1 << (4 - col)) != 0 {
                        self.fill_rect(
                            cursor + col * scale,
                            y + row as i64 * scale,
                            scale,
                            scale,
                            color,
                        );
                        if bold {
                            self.fill_rect(
                                cursor + col * scale + scale,
                                y + row as i64 * scale,
                                scale,
                                scale,
                                color,
                            );
                        }
                    }
                }
            }
            cursor += 6 * scale;
        }
    }

    fn text_width(text: &str, scale: i64, bold: bool) -> i64 {
        let n = text.chars().count() as i64;
        if n == 0 {
            return 0;
        }
        (n * 6 - 1 + if bold { 1 } else { 0 }) * scale
    }

    /// Draw text rotated 90 degrees counter-clockwise (reads bottom to top).
    fn text_vertical(&mut self, x: i64, center_y: i64, text: &str, scale: i64, color: [u8; 3], bold: bool) {
        let count = text.chars().count() as i64;
        if count == 0 {
            return;
        }
        let advance = 6 * scale;
        let total = count * advance - scale;
        let mut top = center_y - total / 2;
        // Glyphs are rotated CCW, so place characters from last to first to make
        // the label read bottom-to-top ("ENTROPY").
        for ch in text.chars().rev() {
            let glyph = glyph_for(ch);
            for (row, bits) in glyph.iter().enumerate() {
                for col in 0..5 {
                    if bits & (1 << (4 - col)) != 0 {
                        let px = x + row as i64 * scale;
                        let py = top + (4 - col as i64) * scale;
                        self.fill_rect(px, py, scale, scale, color);
                        if bold {
                            self.fill_rect(px + scale, py, scale, scale, color);
                        }
                    }
                }
            }
            top += advance;
        }
    }

    fn encode_png(&self) -> Vec<u8> {
        let row_len = WIDTH * 3;
        let mut raw = Vec::with_capacity((row_len + 1) * HEIGHT);
        for y in 0..HEIGHT {
            raw.push(0u8); // filter type: None
            raw.extend_from_slice(&self.pixels[y * row_len..(y + 1) * row_len]);
        }
        let idat = miniz_oxide::deflate::compress_to_vec_zlib(&raw, 6);

        let mut png = Vec::with_capacity(idat.len() + 128);
        png.extend_from_slice(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]);

        let mut ihdr = Vec::with_capacity(13);
        ihdr.extend_from_slice(&(WIDTH as u32).to_be_bytes());
        ihdr.extend_from_slice(&(HEIGHT as u32).to_be_bytes());
        ihdr.extend_from_slice(&[8, 2, 0, 0, 0]); // 8-bit RGB, deflate, no filter, no interlace
        write_png_chunk(&mut png, b"IHDR", &ihdr);
        write_png_chunk(&mut png, b"IDAT", &idat);
        write_png_chunk(&mut png, b"IEND", &[]);
        png
    }
}

fn write_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let crc = crc32_v2::crc32(0, &out[crc_start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn render_entropy_png(entropy: &FileEntropy, file_size: usize) -> Vec<u8> {
    let mut canvas = Canvas::new(WIDTH, HEIGHT, COLOR_BG);

    let plot_x = MARGIN_LEFT as i64;
    let plot_y = MARGIN_TOP as i64;
    let plot_w = (WIDTH - MARGIN_LEFT - MARGIN_RIGHT) as i64;
    let plot_h = (HEIGHT - MARGIN_TOP - MARGIN_BOTTOM) as i64;
    let plot_right = plot_x + plot_w;
    let plot_bottom = plot_y + plot_h;

    // Title
    let title = "ENTROPY GRAPH";
    let title_scale = 3;
    let title_x = (WIDTH as i64 - Canvas::text_width(title, title_scale, true)) / 2;
    canvas.text(title_x, 16, title, title_scale, COLOR_TEXT, true);

    // Horizontal grid lines and Y axis tick labels (entropy 0..8)
    for tick in 0..=4 {
        let value = (8 - tick * 2) as f32;
        let y = plot_y + (tick as i64 * plot_h) / 4;
        if tick != 4 {
            // Dotted light grid line
            let mut x = plot_x;
            while x <= plot_right {
                canvas.fill_rect(x, y, 4, 1, COLOR_GRID);
                x += 8;
            }
        }
        let label = format!("{}", value as i32);
        let lw = Canvas::text_width(&label, 2, false);
        canvas.text(plot_x - lw - 12, y - 7, &label, 2, COLOR_AXIS, false);
    }

    // Vertical grid lines and X axis tick labels
    let x_ticks: [usize; 5] = [0, 1, 2, 3, 4];
    for i in &x_ticks {
        let x = plot_x + (*i as i64 * plot_w) / 4;
        if *i != 0 {
            let mut y = plot_y;
            while y <= plot_bottom {
                canvas.fill_rect(x, y, 1, 4, COLOR_GRID);
                y += 8;
            }
        }
        let offset = if file_size == 0 {
            0
        } else {
            file_size * (*i) / 4
        };
        let label = offset.to_string();
        let width = Canvas::text_width(&label, 2, false);
        let mut label_x = x - width / 2;
        if label_x < 2 {
            label_x = 2;
        }
        if label_x + width > WIDTH as i64 - 2 {
            label_x = WIDTH as i64 - 2 - width;
        }
        canvas.text(label_x, plot_bottom + 14, &label, 2, COLOR_AXIS, false);
    }

    // Axes
    for t in 0..2 {
        canvas.line(plot_x, plot_y - t, plot_x, plot_bottom + t, COLOR_AXIS, 1);
        canvas.line(plot_x - t, plot_bottom, plot_right + t, plot_bottom, COLOR_AXIS, 1);
    }

    // Axis titles
    let y_title = "ENTROPY";
    canvas.text_vertical(26, plot_y + plot_h / 2, y_title, 2, COLOR_TEXT, true);

    let x_title = "FILE OFFSET";
    let x_title_width = Canvas::text_width(x_title, 2, true);
    canvas.text(
        plot_x + (plot_w - x_title_width) / 2,
        plot_bottom + 36,
        x_title,
        2,
        COLOR_TEXT,
        true,
    );

    // Entropy step line + soft area fill (mirrors upstream's (start, h) -> (end, h) trace)
    if !entropy.blocks.is_empty() {
        let total = file_size.max(1) as f32;
        let scale = plot_w as f32 / total;
        let y_for = |value: f32| -> i64 {
            let clamped = value.clamp(0.0, 8.0);
            plot_bottom - (clamped / 8.0 * plot_h as f32).round() as i64
        };
        let x_for = |offset: usize| -> i64 { plot_x + (offset as f32 * scale).round() as i64 };

        // Clip the fill/line to the plot area with a small margin-safe clamp.
        let mut points: Vec<(i64, i64)> = Vec::with_capacity(entropy.blocks.len() * 2);
        for block in &entropy.blocks {
            let x1 = x_for(block.start).clamp(plot_x, plot_right);
            let x2 = x_for(block.end).clamp(plot_x, plot_right);
            let y = y_for(block.entropy).clamp(plot_y, plot_bottom);
            points.push((x1, y));
            points.push((x2, y));
        }

        // Area fill under each block segment (light blue, 40% alpha).
        for block in &entropy.blocks {
            let x1 = x_for(block.start).clamp(plot_x, plot_right);
            let x2 = x_for(block.end).clamp(plot_x, plot_right);
            let y = y_for(block.entropy).clamp(plot_y, plot_bottom);
            if x2 > x1 {
                for x in x1..x2 {
                    for yy in y..plot_bottom {
                        canvas.blend_pixel(x, yy, COLOR_FILL, 96);
                    }
                }
            }
        }

        // Line trace connecting the step points.
        for pair in points.windows(2) {
            canvas.line(pair[0].0, pair[0].1, pair[1].0, pair[1].1, COLOR_LINE, 3);
        }
    }

    canvas.encode_png()
}

/// 5x7 bitmap font, rows top to bottom, bit 4 = leftmost pixel. Only uppercase
/// characters, digits and a few punctuation marks are needed for graph labels.
fn glyph_for(ch: char) -> [u8; 7] {
    match ch {
        'A' => [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        'B' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
        'C' => [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
        'D' => [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
        'E' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
        'F' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
        'G' => [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110],
        'H' => [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
        'I' => [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b11111],
        'J' => [0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100],
        'K' => [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
        'L' => [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
        'M' => [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
        'N' => [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
        'O' => [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        'P' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
        'Q' => [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
        'R' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
        'S' => [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
        'T' => [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
        'U' => [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
        'V' => [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
        'W' => [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001],
        'X' => [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
        'Y' => [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
        'Z' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
        '0' => [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
        '1' => [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        '2' => [0b01110, 0b10001, 0b00001, 0b00010, 0b00100, 0b01000, 0b11111],
        '3' => [0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110],
        '4' => [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
        '5' => [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
        '6' => [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
        '7' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
        '8' => [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
        '9' => [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
        ',' => [0, 0, 0, 0, 0, 0b00100, 0b01000],
        '.' => [0, 0, 0, 0, 0, 0, 0b00100],
        '-' => [0, 0, 0, 0b11111, 0, 0, 0],
        ':' => [0, 0b00100, 0, 0, 0b00100, 0, 0],
        '(' => [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
        ')' => [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
        '/' => [0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0, 0],
        '%' => [0b11001, 0b11010, 0b00100, 0b01000, 0b10110, 0b00110, 0],
        _ => [0; 7],
    }
}
