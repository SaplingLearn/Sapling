"""Unit names and spoken powers as data, for learning/leak_spellings.py (#920).
Data only; no imports, no I/O. The names are answer-token values, so they are
casefolded, and each maps to one symbol. Units that differ only in case or
that are ordinary words on their own ("in", "are") are left out: a name missing
here is a missed spelling, never a false one."""

SQUARED, CUBED = "2", "3"
POWER_WORDS = {"squared": SQUARED, "cubed": CUBED}
PREFIX_POWERS = {"square": 2, "cubic": 3}
MAX_FACTORS = 6  # the longest unit expression read ("kg m^2 s^-3 A^-1" is four)

_NAMES = {
    "m": "metre metres meter meters",
    "cm": "centimetre centimetres centimeter centimeters",
    "mm": "millimetre millimetres millimeter millimeters",
    "km": "kilometre kilometres kilometer kilometers",
    "s": "sec secs second seconds",
    "min": "mins minute minutes",
    "h": "hr hrs hour hours",
    "g": "gram grams",
    "kg": "kilogram kilograms",
    "n": "newton newtons",
    "j": "joule joules",
    "kj": "kilojoule kilojoules",
    "w": "watt watts",
    "kw": "kilowatt kilowatts",
    "pa": "pascal pascals",
    "v": "volt volts",
    "a": "amp amps ampere amperes",
    "c": "coulomb coulombs",
    "k": "kelvin kelvins",
    "mol": "mole moles",
    "l": "litre litres liter liters",
}
UNITS = {name: symbol for symbol, names in _NAMES.items() for name in (symbol, *names.split())}
