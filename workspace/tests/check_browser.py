"""Exercise the local production site with the project's Playwright installation."""

import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import Page, expect, sync_playwright

PORT = int(os.getenv("FRAMEFETCH_WORKSPACE_TEST_PORT", "8130"))
if not 0 < PORT <= 65535:
    raise ValueError("invalid loopback port")
SITE = f"http://127.0.0.1:{PORT}"
ROOT = Path(__file__).resolve().parents[1]
RESOLVER = "/docs/03-链接解析/design/01-解析引擎设计"


def check_width(page: Page) -> None:
    assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), (
        f"horizontal page overflow at {page.url}"
    )
    # A clipped paragraph can be unreadable even when the page itself fits.
    clipped = page.locator("article").evaluate(
        """article => {
            const elements = article.querySelectorAll(
                'p,li,h1,h2,h3,h4,pre,td,th,blockquote'
            );
            for (const element of elements) {
                const rect = element.getBoundingClientRect();
                if (rect.left >= -1 && rect.right <= innerWidth + 1) continue;
                let parent = element.parentElement;
                while (parent && parent !== article) {
                    const overflow = getComputedStyle(parent).overflowX;
                    if (['auto', 'scroll'].includes(overflow)
                        && parent.scrollWidth > parent.clientWidth) break;
                    parent = parent.parentElement;
                }
                if (parent === article) {
                    return element.tagName + ' ' + element.textContent.slice(0, 36);
                }
            }
        }"""
    )
    assert not clipped, f"clipped content at {page.url}: {clipped}"


def check_reader(page: Page, width: int, theme: str) -> None:
    page.goto(SITE, wait_until="networkidle")
    expect(page).to_have_url(SITE + "/docs")
    expect(page.locator("h1")).to_have_text("领域索引")
    expect(page.locator("html." + theme)).to_have_count(1)
    check_width(page)

    page.keyboard.press("Tab")
    skip = page.get_by_role("link", name="跳到正文")
    expect(skip).to_be_focused()
    assert skip.evaluate("el => getComputedStyle(el).outlineStyle !== 'none'")
    page.keyboard.press("Control+k")
    search = page.locator("input:visible").first
    expect(search).to_be_focused()
    search.fill("解析引擎")
    options = page.get_by_role("option")
    expect(options.first).to_contain_text("解析引擎设计")
    page.keyboard.press("Escape")
    expect(skip).to_be_focused()

    # Capture the text passed to the clipboard without changing the user's clipboard.
    page.evaluate(
        """() => {
            navigator.clipboard.write = async ([item]) => {
                const data = await item.getType('text/plain');
                window.copied = await data.text();
            };
            navigator.clipboard.writeText = async text => { window.copied = text; };
        }"""
    )
    page.get_by_role("button", name="复制 Markdown", exact=True).click()
    page.wait_for_function("() => typeof window.copied === 'string'")
    copied = page.evaluate("() => window.copied")
    assert copied == (ROOT / "content/index.mdx").read_text(encoding="utf8")
    page.get_by_role("button", name="打开", exact=True).click()
    expect(page.locator("a[href='/docs.md']:visible")).to_have_count(1)
    source_link = page.locator(
        "a[href*='blob/main/workspace/content/index.mdx']:visible"
    )
    expect(source_link).to_have_count(1)
    actions = page.locator(
        "a[href^='https://chatgpt.com/'],a[href^='https://claude.ai/']"
    )
    expect(actions).to_have_count(2)
    for link in actions.all():
        target = unquote(link.get_attribute("href") or "")
        assert "127.0.0.1" not in target and "workspace/content/index.mdx" in target
    page.keyboard.press("Escape")

    if width == 390:
        page.locator("#nd-subnav").get_by_role("button", name="打开侧栏").click()
        expect(page.get_by_role("button", name="链接解析")).to_be_visible()
        page.keyboard.press("Escape")
        expect(
            page.locator("#nd-subnav").get_by_role("button", name="打开侧栏")
        ).to_be_visible()
    page.keyboard.press("Control+k")
    search.fill("解析引擎")
    expect(options.first).to_contain_text("解析引擎设计")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowUp")
    page.keyboard.press("Enter")
    expect(page.locator("h1")).to_have_text("解析引擎设计")
    assert unquote(urlsplit(page.url).path) == RESOLVER
    page.goto(SITE + RESOLVER + "#8-失败分类", wait_until="networkidle")
    expect(page.locator('[id="8-失败分类"]')).to_be_in_viewport()
    check_width(page)


def check_diagram(page: Page, width: int, theme: str) -> None:
    page.goto(SITE + "/docs/architecture", wait_until="networkidle")
    diagram = page.locator(".diagram")
    expect(diagram.locator("svg")).to_be_visible()
    expect(diagram).to_have_attribute("data-zoomed", "false")
    assert diagram.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    page.get_by_role("button", name="放大图表").press("Enter")
    expect(diagram).to_have_attribute("data-zoomed", "true")
    assert diagram.evaluate("e => e.scrollWidth > e.clientWidth")
    page.keyboard.press("Tab")
    expect(diagram).to_be_focused()
    page.keyboard.press("ArrowRight")
    page.wait_for_function("() => document.querySelector('.diagram').scrollLeft > 0")
    check_width(page)
    page.get_by_role("button", name="适应宽度").click()
    expect(diagram).to_have_attribute("data-zoomed", "false")
    if width == 390:
        page.locator("#nd-subnav").get_by_role("button", name="打开侧栏").click()
        page.get_by_role("button", name="切换主题").click()
    else:
        page.get_by_role("button", name="更多选项").click()
        label = "深色" if theme == "light" else "浅色"
        page.get_by_label(label, exact=True).click()
    expect(page.locator("html." + theme)).to_have_count(0)
    page.keyboard.press("Escape")
    expect(diagram.locator("svg")).to_be_visible()
    check_width(page)


def check_articles(page: Page, theme: str) -> int:
    content = ROOT / "content"
    articles = {
        "": content / "index.mdx",
        "/architecture": ROOT / "ARCHITECTURE.md",
        "/project": ROOT / "PROJECT.md",
    }
    for path in sorted(content.rglob("*.md")):
        articles["/" + path.relative_to(content).with_suffix("").as_posix()] = path
    for slug, path in articles.items():
        response = page.goto(f"{SITE}/docs{slug}", wait_until="domcontentloaded")
        assert response and response.ok, path
        expect(page.locator("article h1")).to_have_count(1)
        expect(page.locator("html." + theme)).to_have_count(1)
        count = path.read_text(encoding="utf8").count("```mermaid")
        if count:
            expect(page.locator(".diagram svg[aria-roledescription]")).to_have_count(
                count
            )
            expect(page.get_by_role("button", name="放大图表")).to_have_count(count)
        page.evaluate("() => document.fonts.ready.then(() => true)")
        check_width(page)
    return len(articles)


def main() -> None:
    expect.set_options(timeout=15_000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for width in (1440, 390):
            for theme in ("light", "dark"):
                context = browser.new_context(
                    viewport={"width": width, "height": 900 if width > 390 else 844},
                    locale="zh-CN",
                    color_scheme=theme,
                    reduced_motion="reduce",
                )
                page = context.new_page()
                page.set_default_timeout(30_000)
                errors: list[str] = []
                page.on(
                    "pageerror", lambda error, events=errors: events.append(str(error))
                )
                try:
                    check_reader(page, width, theme)
                    count = check_articles(page, theme)
                    check_diagram(page, width, theme)
                    assert not errors, errors
                    print(width, theme, count, "pages OK", flush=True)
                finally:
                    context.close()
        browser.close()


if __name__ == "__main__":
    main()
