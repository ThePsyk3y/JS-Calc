//! The math engine, written in Rust and compiled to WebAssembly.
//!
//! JavaScript is kept at the browser boundary for DOM, Canvas, and Fetch APIs.

static mut INPUT: [u8; 4096] = [0; 4096];
static mut ERROR: u32 = 0;

const ERR_SYNTAX: u32 = 1;
const ERR_VARIABLE: u32 = 2;
const ERR_DIV_ZERO: u32 = 3;
const ERR_DOMAIN: u32 = 4;
const ERR_FACTORIAL: u32 = 5;
const ERR_TOO_LARGE: u32 = 6;

#[no_mangle]
pub extern "C" fn input_ptr() -> *mut u8 {
    unsafe { core::ptr::addr_of_mut!(INPUT) as *mut u8 }
}

#[no_mangle]
pub extern "C" fn last_error() -> u32 {
    unsafe { ERROR }
}

#[no_mangle]
pub extern "C" fn evaluate_input(length: u32, x: f64, degrees: u32, allow_x: u32) -> f64 {
    unsafe { ERROR = 0; }
    if length == 0 || length as usize > 4096 {
        unsafe { ERROR = ERR_SYNTAX; }
        return f64::NAN;
    }
    let source = unsafe { core::slice::from_raw_parts(core::ptr::addr_of!(INPUT) as *const u8, length as usize) };
    let mut parser = Parser { source, position: 0, x, degrees: degrees != 0, allow_x: allow_x != 0, error: 0 };
    match parser.add_sub() {
        Ok(value) => {
            parser.space();
            if parser.position != parser.source.len() { parser.fail(ERR_SYNTAX); }
            if parser.error == 0 && value.is_finite() { value }
            else {
                if parser.error == 0 { parser.fail(ERR_TOO_LARGE); }
                unsafe { ERROR = parser.error; }
                f64::NAN
            }
        }
        Err(error) => {
            unsafe { ERROR = error; }
            f64::NAN
        }
    }
}

struct Parser<'a> {
    source: &'a [u8],
    position: usize,
    x: f64,
    degrees: bool,
    allow_x: bool,
    error: u32,
}

impl<'a> Parser<'a> {
    fn fail(&mut self, code: u32) { if self.error == 0 { self.error = code; } }
    fn space(&mut self) { while self.position < self.source.len() && self.source[self.position].is_ascii_whitespace() { self.position += 1; } }
    fn peek(&mut self) -> Option<u8> { self.space(); self.source.get(self.position).copied() }
    fn eat(&mut self, byte: u8) -> bool { if self.peek() == Some(byte) { self.position += 1; true } else { false } }
    fn expect(&mut self, byte: u8) -> Result<(), u32> { if self.eat(byte) { Ok(()) } else { Err(ERR_SYNTAX) } }

    fn add_sub(&mut self) -> Result<f64, u32> {
        let mut value = self.mul_div()?;
        loop {
            if self.eat(b'+') { value += self.mul_div()?; }
            else if self.eat(b'-') { value -= self.mul_div()?; }
            else { return Ok(value); }
        }
    }

    fn starts_value(&mut self) -> bool {
        match self.peek() {
            Some(byte) if byte.is_ascii_digit() || byte == b'.' || byte == b'(' => true,
            Some(byte) if byte.is_ascii_alphabetic() => true,
            _ => false,
        }
    }

    fn mul_div(&mut self) -> Result<f64, u32> {
        let mut value = self.unary()?;
        loop {
            if self.eat(b'*') { value *= self.unary()?; }
            else if self.eat(b'/') {
                let divisor = self.unary()?;
                if divisor == 0.0 { return Err(ERR_DIV_ZERO); }
                value /= divisor;
            } else if self.starts_value() { value *= self.unary()?; }
            else { return Ok(value); }
        }
    }

    fn unary(&mut self) -> Result<f64, u32> {
        if self.eat(b'+') { self.unary() }
        else if self.eat(b'-') { Ok(-self.unary()?) }
        else { self.power() }
    }

    fn power(&mut self) -> Result<f64, u32> {
        let base = self.postfix()?;
        if self.eat(b'^') { Ok(base.powf(self.unary()?)) } else { Ok(base) }
    }

    fn postfix(&mut self) -> Result<f64, u32> {
        let mut value = self.primary()?;
        loop {
            if self.eat(b'%') { value /= 100.0; }
            else if self.eat(b'!') {
                if value < 0.0 || value > 170.0 || value.fract() != 0.0 { return Err(ERR_FACTORIAL); }
                let mut result = 1.0;
                let mut n = 2_u32;
                while n <= value as u32 { result *= n as f64; n += 1; }
                value = result;
            } else { return Ok(value); }
        }
    }

    fn primary(&mut self) -> Result<f64, u32> {
        if self.eat(b'(') {
            let value = self.add_sub()?;
            self.expect(b')')?;
            return Ok(value);
        }
        if matches!(self.peek(), Some(byte) if byte.is_ascii_digit() || byte == b'.') {
            return self.number();
        }
        if matches!(self.peek(), Some(byte) if byte.is_ascii_alphabetic()) {
            return self.identifier();
        }
        Err(ERR_SYNTAX)
    }

    fn number(&mut self) -> Result<f64, u32> {
        self.space();
        let start = self.position;
        while matches!(self.source.get(self.position), Some(byte) if byte.is_ascii_digit() || *byte == b'.') { self.position += 1; }
        if matches!(self.source.get(self.position).copied(), Some(b'e' | b'E')) {
            let mut exponent_position = self.position + 1;
            if matches!(self.source.get(exponent_position).copied(), Some(b'+' | b'-')) { exponent_position += 1; }
            if matches!(self.source.get(exponent_position).copied(), Some(byte) if byte.is_ascii_digit()) {
                self.position = exponent_position;
                while matches!(self.source.get(self.position), Some(byte) if byte.is_ascii_digit()) { self.position += 1; }
            }
        }
        let text = core::str::from_utf8(&self.source[start..self.position]).map_err(|_| ERR_SYNTAX)?;
        text.parse::<f64>().map_err(|_| ERR_SYNTAX)
    }

    fn identifier(&mut self) -> Result<f64, u32> {
        self.space();
        let start = self.position;
        while matches!(self.source.get(self.position), Some(byte) if byte.is_ascii_alphabetic()) { self.position += 1; }
        let name = core::str::from_utf8(&self.source[start..self.position]).map_err(|_| ERR_SYNTAX)?;
        match name {
            "pi" => Ok(core::f64::consts::PI),
            "e" => Ok(core::f64::consts::E),
            "x" => if self.allow_x { Ok(self.x) } else { Err(ERR_VARIABLE) },
            "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "sqrt" | "ln" | "log" | "abs" | "exp" => {
                self.expect(b'(')?;
                let value = self.add_sub()?;
                self.expect(b')')?;
                self.function(name, value)
            }
            _ => Err(ERR_SYNTAX),
        }
    }

    fn function(&mut self, name: &str, value: f64) -> Result<f64, u32> {
        let radians = if self.degrees { value * core::f64::consts::PI / 180.0 } else { value };
        let result = match name {
            "sin" => radians.sin(),
            "cos" => radians.cos(),
            "tan" => radians.tan(),
            "asin" if value >= -1.0 && value <= 1.0 => { let angle = value.asin(); if self.degrees { angle * 180.0 / core::f64::consts::PI } else { angle } },
            "acos" if value >= -1.0 && value <= 1.0 => { let angle = value.acos(); if self.degrees { angle * 180.0 / core::f64::consts::PI } else { angle } },
            "atan" => { let angle = value.atan(); if self.degrees { angle * 180.0 / core::f64::consts::PI } else { angle } },
            "sqrt" if value >= 0.0 => value.sqrt(),
            "ln" if value > 0.0 => value.ln(),
            "log" if value > 0.0 => value.log10(),
            "abs" => value.abs(),
            "exp" => value.exp(),
            _ => return Err(ERR_DOMAIN),
        };
        if result.is_finite() { Ok(result) } else { Err(ERR_TOO_LARGE) }
    }
}
