#!/usr/bin/env python3
"""
Deterministic WebExtension i18n & storefront metadata verification suite for
sec-edgar-search-firefox.

Checks:
  1. Valid UTF-8 JSON (with duplicate-key rejection) across manifest.json,
     _locales/<locale>/messages.json, and store-listings/**/*.json.
  2. manifest.json declares "default_locale": "en", "__MSG_appName__",
     "__MSG_appDesc__", and valid __MSG_*__ references, while keeping omnibox
     keyword "edgar" and SEC endpoints intact.
  3. Coverage of all 45+ required WebExtension locales (including Burmese `my`),
     using canonical WebExtension underscore directory names.
  4. 100% key and placeholder parity against _locales/en/messages.json, with
     zero stray/unmatched $...$ tokens.
  5. Strict Chrome Web Store & Firefox AMO character budgets measured in both
     Unicode code points (len) and UTF-16 code units:
       - len(appName) <= 45
       - len(actionTitle) <= 45
       - len(appDesc) <= 132
  6. Preservation of immutable SEC EDGAR operators/codes (form:10-K, CIK, HTTP,
     10-K, 10-Q, 8-K, DEF 14A, 13F-HR, Form 4), ASCII digits (zero non-ASCII
     numeral substitution), Unicode script purity, and store-listing
     policy_revision parity.
"""

from __future__ import annotations

import json
import re
import unicodedata
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = REPO_ROOT / "public" / "manifest.json"
LOCALES_DIR = REPO_ROOT / "_locales"
STORE_DIR = REPO_ROOT / "store-listings"
DIST_DIR = REPO_ROOT / "dist"
DIST_CHROMIUM_DIR = REPO_ROOT / "dist-chromium"

REQUIRED_LOCALES = {
    "en", "en_GB", "es", "es_419", "pt_BR", "pt_PT", "fr", "de", "it", "nl",
    "sv", "da", "no", "nb", "nn", "fi", "pl", "cs", "sk", "hu", "ro", "hr",
    "sl", "ca", "el", "tr", "ru", "uk", "ar", "he", "fa", "ur", "hi", "mr",
    "bn", "gu", "kn", "ml", "ta", "te", "th", "vi", "id", "ms", "ja", "ko",
    "zh_CN", "zh_TW", "my",
}

FIREFOX_ONLY_LOCALES = frozenset({"my", "nb", "nn", "ur"})

# Official Chrome Web Store supported locales (55 codes):
# https://developer.chrome.com/docs/extensions/reference/api/i18n
CWS_SUPPORTED_LOCALES = frozenset({
    "am", "ar", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "en_AU",
    "en_GB", "en_US", "es", "es_419", "et", "fa", "fi", "fil", "fr", "gu",
    "he", "hi", "hr", "hu", "id", "it", "ja", "kn", "ko", "lt", "lv", "ml",
    "mr", "ms", "nl", "no", "pl", "pt_BR", "pt_PT", "ro", "ru", "sk", "sl",
    "sr", "sv", "sw", "ta", "te", "th", "tr", "uk", "vi", "zh_CN", "zh_TW",
})

LATIN_LOCALES = {
    "en", "en_GB", "es", "es_419", "pt_BR", "pt_PT", "fr", "de", "it", "nl",
    "sv", "da", "no", "nb", "nn", "fi", "pl", "cs", "sk", "hu", "ro", "hr",
    "sl", "ca", "tr", "vi", "id", "ms", "et", "lt", "lv", "fil",
}

EXPECTED_SCRIPT_PREFIXES: dict[str, tuple[str, ...]] = {
    "ru": ("CYRILLIC",),
    "uk": ("CYRILLIC",),
    "bg": ("CYRILLIC",),
    "el": ("GREEK",),
    "ar": ("ARABIC",),
    "fa": ("ARABIC",),
    "ur": ("ARABIC",),
    "he": ("HEBREW",),
    "hi": ("DEVANAGARI",),
    "mr": ("DEVANAGARI",),
    "bn": ("BENGALI",),
    "gu": ("GUJARATI",),
    "kn": ("KANNADA",),
    "ml": ("MALAYALAM",),
    "ta": ("TAMIL",),
    "te": ("TELUGU",),
    "th": ("THAI",),
    "my": ("MYANMAR",),
    "ja": ("CJK", "HIRAGANA", "KATAKANA", "IDEOGRAPHIC"),
    "ko": ("HANGUL", "CJK"),
    "zh_CN": ("CJK",),
    "zh_TW": ("CJK",),
}

BANNED_PROMO_PHRASES = (
    "delve",
    "supercharge",
    "unleash",
    "elevate",
    "realm",
    "seamless",
    "seamlessly",
    "game-changer",
    "cutting-edge",
    "next-generation",
    "revolutionize",
    "tapestry",
)


def load_json_strict(path: Path) -> dict:
    """Parse UTF-8 JSON while rejecting duplicate object keys."""

    def no_dup_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
        out: dict[str, object] = {}
        for k, v in pairs:
            if k in out:
                raise ValueError(f"Duplicate JSON key {k!r} in {path}")
            out[k] = v
        return out

    raw = path.read_text(encoding="utf-8")
    data = json.loads(raw, object_pairs_hook=no_dup_pairs)
    if not isinstance(data, dict):
        raise ValueError(f"Expected top-level JSON object in {path}")
    return data


def utf16_units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


class ExtensionI18nTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = load_json_strict(MANIFEST_PATH)
        cls.en_catalog = load_json_strict(LOCALES_DIR / "en" / "messages.json")
        cls.locale_dirs = sorted(
            p.name for p in LOCALES_DIR.iterdir() if p.is_dir()
        )
        cls.catalogs: dict[str, dict] = {
            loc: load_json_strict(LOCALES_DIR / loc / "messages.json")
            for loc in cls.locale_dirs
        }

    def test_manifest_i18n_wiring(self) -> None:
        self.assertEqual(self.manifest.get("default_locale"), "en")
        self.assertEqual(self.manifest.get("name"), "__MSG_appName__")
        self.assertEqual(self.manifest.get("description"), "__MSG_appDesc__")
        self.assertEqual(
            self.manifest.get("action", {}).get("default_title"),
            "__MSG_actionTitle__",
        )
        self.assertEqual(
            self.manifest.get("omnibox", {}).get("keyword"),
            "edgar",
        )
        self.assertNotIn("tabs", self.manifest.get("permissions", []))
        self.assertEqual(
            self.manifest.get("host_permissions"),
            ["https://efts.sec.gov/*"],
        )
        self.assertEqual(
            self.manifest.get("browser_specific_settings", {})
            .get("gecko", {})
            .get("data_collection_permissions"),
            {
                "required": ["searchTerms"],
                "optional": ["personallyIdentifyingInfo"],
            },
        )

        # Every __MSG_<key>__ token in manifest.json must exist in en catalog.
        manifest_raw = MANIFEST_PATH.read_text(encoding="utf-8")
        referenced = set(re.findall(r"__MSG_([A-Za-z0-9_@]+)__", manifest_raw))
        self.assertGreaterEqual(len(referenced), 3)
        for key in referenced:
            self.assertIn(
                key,
                self.en_catalog,
                f"Manifest references __MSG_{key}__ missing from _locales/en/messages.json",
            )

    def test_required_45_plus_locales_present_and_well_named(self) -> None:
        shipped = set(self.locale_dirs)
        missing = REQUIRED_LOCALES - shipped
        self.assertFalse(missing, f"Missing required WebExtension locales: {sorted(missing)}")
        self.assertGreaterEqual(len(shipped), 54)
        for loc in ("my", "nb", "nn", "no", "fa", "ur"):
            self.assertIn(loc, shipped)

        for loc in self.locale_dirs:
            self.assertRegex(
                loc,
                r"^[a-z]{2,3}(?:_(?:[A-Z]{2}|\d{3}))?$",
                f"Locale folder {loc!r} must use WebExtension underscore format",
            )

    def test_key_and_placeholder_parity_across_all_locales(self) -> None:
        en_keys = set(self.en_catalog.keys())
        self.assertGreaterEqual(len(en_keys), 25)

        for loc, catalog in self.catalogs.items():
            with self.subTest(locale=loc):
                self.assertEqual(
                    set(catalog.keys()),
                    en_keys,
                    f"Key parity mismatch in _locales/{loc}/messages.json",
                )
                for key, en_entry in self.en_catalog.items():
                    entry = catalog[key]
                    msg = entry.get("message")
                    self.assertIsInstance(msg, str)
                    assert isinstance(msg, str)
                    self.assertTrue(msg.strip(), f"[{loc}] empty message for {key}")
                    self.assertEqual(
                        msg,
                        msg.strip(),
                        f"[{loc}] leading/trailing whitespace in {key}",
                    )

                    en_ph = en_entry.get("placeholders", {})
                    loc_ph = entry.get("placeholders", {})
                    self.assertEqual(
                        set(loc_ph.keys()),
                        set(en_ph.keys()),
                        f"[{loc}] placeholder definition keys mismatch in {key}",
                    )
                    for ph_name, ph_spec in en_ph.items():
                        self.assertEqual(
                            loc_ph[ph_name].get("content"),
                            ph_spec.get("content"),
                            f"[{loc}] placeholder {ph_name!r} positional binding mismatch in {key}",
                        )

                    expected_tokens = {name.upper() for name in en_ph.keys()}
                    actual_tokens = set(re.findall(r"\$([A-Za-z0-9_@]+)\$", msg))
                    self.assertEqual(
                        actual_tokens,
                        expected_tokens,
                        f"[{loc}] $PLACEHOLDER$ usage mismatch in {key}: {msg!r}",
                    )

                    # Ensure no stray unescaped positional/dollar tokens remain.
                    stripped_tokens = re.sub(r"\$[A-Za-z0-9_@]+\$", "", msg)
                    self.assertNotIn(
                        "$",
                        stripped_tokens,
                        f"[{loc}] unexpected raw '$' character in {key}: {msg!r}",
                    )

    def test_cws_and_amo_character_limits(self) -> None:
        for loc, catalog in self.catalogs.items():
            with self.subTest(locale=loc):
                app_name = catalog["appName"]["message"]
                action_title = catalog["actionTitle"]["message"]
                app_desc = catalog["appDesc"]["message"]

                self.assertLessEqual(
                    len(app_name),
                    45,
                    f"[{loc}] appName exceeds 45 chars ({len(app_name)}): {app_name!r}",
                )
                self.assertLessEqual(
                    utf16_units(app_name),
                    45,
                    f"[{loc}] appName exceeds 45 UTF-16 units ({utf16_units(app_name)})",
                )
                self.assertLessEqual(
                    len(action_title),
                    45,
                    f"[{loc}] actionTitle exceeds 45 chars ({len(action_title)})",
                )
                self.assertLessEqual(
                    len(app_desc),
                    132,
                    f"[{loc}] appDesc exceeds 132 chars ({len(app_desc)}): {app_desc!r}",
                )
                self.assertLessEqual(
                    utf16_units(app_desc),
                    132,
                    f"[{loc}] appDesc exceeds 132 UTF-16 units ({utf16_units(app_desc)})",
                )

    def test_technical_tokens_ascii_digits_and_script_purity(self) -> None:
        edgar_ts = (REPO_ROOT / "src" / "lib" / "edgar.ts").read_text(encoding="utf-8")
        for form_code in ("10-K", "10-Q", "8-K", "DEF 14A", "13F-HR", '"4"', "20-F", "6-K"):
            self.assertIn(form_code, edgar_ts)

        for loc, catalog in self.catalogs.items():
            with self.subTest(locale=loc):
                self.assertIn("form:10-K", catalog["omniboxIdleHint"]["message"])
                self.assertIn("CIK", catalog["omniboxCikFilter"]["message"])
                self.assertIn("HTTP", catalog["searchFailedHttp"]["message"])

                all_text = "\n".join(v["message"] for v in catalog.values())
                desc_path = STORE_DIR / loc / "description.txt"
                if desc_path.exists():
                    all_text += "\n" + desc_path.read_text(encoding="utf-8")

                for ch in all_text:
                    # Reject any non-ASCII decimal digit (Eastern Arabic, Myanmar, Devanagari, Thai, etc.)
                    if unicodedata.category(ch) == "Nd":
                        self.assertTrue(
                            "0" <= ch <= "9",
                            f"[{loc}] non-ASCII digit {ch!r} ({unicodedata.name(ch, '?')}) detected",
                        )

                    # Verify script purity for letters outside Latin technical tokens
                    if unicodedata.category(ch).startswith("L") and ord(ch) > 127:
                        uname = unicodedata.name(ch, "")
                        if loc in LATIN_LOCALES:
                            self.assertTrue(
                                uname.startswith("LATIN"),
                                f"[{loc}] unexpected non-Latin letter {ch!r} ({uname})",
                            )
                        elif loc in EXPECTED_SCRIPT_PREFIXES:
                            allowed = EXPECTED_SCRIPT_PREFIXES[loc]
                            self.assertTrue(
                                uname.startswith("LATIN")
                                or any(uname.startswith(p) for p in allowed),
                                f"[{loc}] unexpected cross-script letter {ch!r} ({uname})",
                            )

    def test_store_listings_and_policy_revision_parity(self) -> None:
        policy_file = STORE_DIR / "policy_revision.json"
        self.assertTrue(policy_file.is_file(), "Missing store-listings/policy_revision.json")
        policy = load_json_strict(policy_file)
        revision = policy.get("policy_revision")
        self.assertIsInstance(revision, str)
        self.assertEqual(policy.get("default_locale"), "en")
        self.assertEqual(sorted(policy.get("locales", [])), self.locale_dirs)

        store_dirs = sorted(p.name for p in STORE_DIR.iterdir() if p.is_dir())
        self.assertEqual(store_dirs, self.locale_dirs)

        for loc in self.locale_dirs:
            with self.subTest(locale=loc):
                s_dir = STORE_DIR / loc
                name_txt = (s_dir / "name.txt").read_text(encoding="utf-8").strip()
                summary_txt = (s_dir / "summary.txt").read_text(encoding="utf-8").strip()
                desc_txt = (s_dir / "description.txt").read_text(encoding="utf-8").strip()
                meta = load_json_strict(s_dir / "metadata.json")

                self.assertEqual(name_txt, self.catalogs[loc]["appName"]["message"])
                self.assertEqual(summary_txt, self.catalogs[loc]["appDesc"]["message"])
                self.assertLessEqual(len(name_txt), 45)
                self.assertLessEqual(len(summary_txt), 132)
                self.assertGreaterEqual(len(desc_txt), 250)
                self.assertLessEqual(len(desc_txt), 4000)

                # Plain-text store rules: zero raw Markdown emphasis/headings
                self.assertNotIn("**", desc_txt)
                self.assertNotIn("##", desc_txt)

                # Immutable technical syntax documented in every store description
                for required_token in (
                    "edgar",
                    "form:10-K",
                    "forms:10-K,8-K",
                    "cik:0000320193",
                    "after:YYYY-MM-DD",
                    "before:YYYY-MM-DD",
                    "13F-HR",
                    "Form 4",
                    "User-Agent",
                    "efts.sec.gov",
                    "sec.gov",
                ):
                    self.assertIn(
                        required_token,
                        desc_txt,
                        f"[{loc}] store description missing technical token {required_token!r}",
                    )

                self.assertEqual(meta.get("locale"), loc)
                self.assertEqual(meta.get("policy_revision"), revision)
                self.assertEqual(meta.get("name"), name_txt)
                self.assertEqual(meta.get("summary"), summary_txt)

                lower_blob = f"{name_txt} {summary_txt} {desc_txt}".lower()
                for banned in BANNED_PROMO_PHRASES:
                    self.assertIsNone(
                        re.search(rf"\b{re.escape(banned)}\b", lower_blob),
                        f"[{loc}] banned promotional phrase {banned!r} found in store copy",
                    )

        self.assertEqual(policy.get("firefox_locale_count"), len(self.locale_dirs))
        expected_cr_count = len(set(self.locale_dirs) - FIREFOX_ONLY_LOCALES)
        self.assertEqual(policy.get("chromium_locale_count"), expected_cr_count)
        self.assertEqual(
            sorted(policy.get("firefox_only_locales", [])),
            sorted(FIREFOX_ONLY_LOCALES),
        )

    def test_persian_store_listing_has_no_zwnj(self) -> None:
        """AMO rejects U+200C (ZWNJ) in Persian store metadata fields."""
        fa_dir = STORE_DIR / "fa"
        for fname in ("name.txt", "summary.txt", "description.txt", "metadata.json"):
            content = (fa_dir / fname).read_text(encoding="utf-8")
            self.assertNotIn(
                "\u200c",
                content,
                f"store-listings/fa/{fname} contains U+200C ZWNJ forbidden by AMO",
            )

    def test_nynorsk_and_regional_splits_are_distinct(self) -> None:
        """Verify Nynorsk is authentic and regional locale pairs are genuinely distinct."""
        nn_blob = (
            "\n".join(v["message"] for v in self.catalogs["nn"].values())
            + "\n"
            + (STORE_DIR / "nn" / "description.txt").read_text(encoding="utf-8")
        ).lower()
        nb_blob = (
            "\n".join(v["message"] for v in self.catalogs["nb"].values())
            + "\n"
            + (STORE_DIR / "nb" / "description.txt").read_text(encoding="utf-8")
        ).lower()
        self.assertNotEqual(nn_blob, nb_blob)
        self.assertIn("ikkje", nn_blob, "nn locale must use authentic Nynorsk ('ikkje')")

        for a, b in (("zh_TW", "zh_CN"), ("pt_PT", "pt_BR"), ("es", "es_419"), ("ms", "id")):
            with self.subTest(pair=(a, b)):
                self.assertNotEqual(
                    self.catalogs[a],
                    self.catalogs[b],
                    f"{a} and {b} message catalogs must not be identical copies",
                )
                self.assertNotEqual(
                    (STORE_DIR / a / "description.txt").read_text(encoding="utf-8"),
                    (STORE_DIR / b / "description.txt").read_text(encoding="utf-8"),
                    f"{a} and {b} store descriptions must not be identical copies",
                )

    def test_dist_bundle_parity_when_built(self) -> None:
        if not (DIST_DIR / "manifest.json").exists():
            self.skipTest("dist/ not built; run npm run build first")
        dist_manifest = load_json_strict(DIST_DIR / "manifest.json")
        self.assertEqual(dist_manifest, self.manifest)
        self.assertEqual(
            dist_manifest.get("host_permissions"),
            ["https://efts.sec.gov/*"],
        )
        dist_locales = sorted(
            p.name for p in (DIST_DIR / "_locales").iterdir() if p.is_dir()
        )
        self.assertEqual(dist_locales, self.locale_dirs)
        for loc in ("my", "nb", "nn", "no", "fa", "ur"):
            self.assertIn(loc, dist_locales)
        for loc in self.locale_dirs:
            dist_cat = load_json_strict(DIST_DIR / "_locales" / loc / "messages.json")
            self.assertEqual(dist_cat, self.catalogs[loc])

        if not (DIST_CHROMIUM_DIR / "manifest.json").exists():
            self.skipTest("dist-chromium/ not built; run npm run build first")
        cr_manifest = load_json_strict(DIST_CHROMIUM_DIR / "manifest.json")
        self.assertNotIn("browser_specific_settings", cr_manifest)
        self.assertNotIn("tabs", cr_manifest.get("permissions", []))
        self.assertEqual(
            cr_manifest.get("host_permissions"),
            ["https://efts.sec.gov/*"],
        )
        self.assertEqual(
            cr_manifest.get("background", {}).get("service_worker"),
            "background/index.js",
        )
        self.assertEqual(cr_manifest.get("version"), self.manifest.get("version"))
        cr_locales = sorted(
            p.name for p in (DIST_CHROMIUM_DIR / "_locales").iterdir() if p.is_dir()
        )
        expected_cr_locales = sorted(set(self.locale_dirs) - FIREFOX_ONLY_LOCALES)
        self.assertEqual(cr_locales, expected_cr_locales)
        invalid_cws = sorted(set(cr_locales) - CWS_SUPPORTED_LOCALES)
        self.assertFalse(
            invalid_cws,
            f"dist-chromium/_locales contains unsupported CWS locale folders: {invalid_cws}",
        )
        for loc in cr_locales:
            cr_cat = load_json_strict(DIST_CHROMIUM_DIR / "_locales" / loc / "messages.json")
            self.assertEqual(cr_cat, self.catalogs[loc])


if __name__ == "__main__":
    unittest.main(verbosity=2)
