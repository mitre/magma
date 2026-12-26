"""Every address in the code of the web pages leads to something that is there, and all work goes through /api/v2.

The test finds the addresses in the sources and compares them with the routes of Caldera, so it runs from the folder of Caldera:
python -m pytest plugins/magma/tests

It does not see an address that is put together while a page runs, such as '/api' + name, nor what a value of the page in an address is.
"""
import re
from pathlib import Path
from unittest import mock

import pytest
from aiohttp import web

import server
from app.api.rest_api import RestApi
from app.api.v2 import make_app
from plugins.magma import hook

MAGMA = Path(__file__).parents[1]
CALDERA = Path(server.__file__).parent
API = '/api/v2/'
# What a page may use beside the API
OUTSIDE = {
    '/enter': 'the login',
    '/logout': 'the login',
    '/api/docs': 'the page that describes the API',
}
BY_PLUGINS = {
    '/docs/index.html': 'the manual, a page of the plugin fieldmanual',
    '/plugin/<value>/gui': 'the page of a plugin that has none for these pages',
}
OLD_PAGES = '/gui/'  # the styles and scripts that such a page of a plugin needs

VALUE = '<value>'
PLACEHOLDER = re.compile(r'\$\{(?:[^{}]|\{[^{}]*\})*\}')
COMMENT = re.compile(r'^\s*(?://|/?\*|#(?!\S)).*$', re.MULTILINE)
# "/enter", "api/v2/agents", `${origin}/enter?x=1`: a text that starts with a slash or with the first word of an address
ADDRESS = re.compile(r"""(?:\$api\s*\.\s*(\w+)\(\s*)?(["'`])(?:%s)?(?=/|api/|plugin/|file/|gui/)/?([\w./:%%<>-]*)(?:[?#][^"'`]*)?\2""" % VALUE)
PAGE = re.compile(r'\bpath: "([^"]*)"')


def _sources() -> dict[str, str]:
    """The files of the pages and of the plugin -> what is in them. The copies of the pages of other plugins are theirs to test."""
    paths = [*MAGMA.glob('*.html'), *MAGMA.glob('*.py'), *MAGMA.glob('app/**/*.py'), *MAGMA.glob('src/**/*.vue'), *MAGMA.glob('src/**/*.js')]
    names = {path.relative_to(MAGMA).as_posix(): path for path in sorted(paths)}
    return {name: path.read_text(encoding='utf-8') for name, path in names.items() if not name.startswith(('src/tests/', 'src/plugins/'))}


def _find_addresses(text: str) -> set[tuple[str, str]]:
    """(method, address) for each address in a source, without what comes after "?". The method is empty where the code does not name it."""
    return {(method.upper(), '/' + address) for method, _, address in ADDRESS.findall(PLACEHOLDER.sub(VALUE, COMMENT.sub('', text)))}


def _fits(address: str, known: str) -> bool:
    """A value can also be a word of the route, such as report or event-logs."""
    parts, words = address.split('/'), known.split('/')
    return len(parts) == len(words) and all(VALUE in part or word[:1] in ('{', ':') or part == word for part, word in zip(parts, words))


@pytest.fixture
async def find_fault(monkeypatch):
    """Tells what is wrong with an address of a page, None if nothing is."""
    monkeypatch.chdir(CALDERA)
    services = mock.MagicMock()
    app = services.get('app_svc').application = web.Application()
    old_api = RestApi(services)
    await old_api.enable()
    app.add_subapp('/api/v2', make_app(services))
    server.init_swagger_documentation(app)
    await hook.enable(services)
    # It answers every address that nothing else answers with the start of the pages
    routes = [route for route in app.router.routes() if route.handler != old_api.handle_catch]
    folders = {info['prefix']: Path(info['directory']) for info in (resource.get_info() for resource in app.router.resources()) if 'directory' in info}
    pages = [path for path in PAGE.findall((MAGMA / 'src/router.js').read_text(encoding='utf-8')) if '*' not in path]
    assert len(pages) >= 16  # As many as today. Lower it only with a reason.

    def _find_fault(method, address):
        if address.startswith('/src/'):  # the build puts it into the pages
            return None if (MAGMA / address[1:]).is_file() else 'no such file'
        if address.startswith(OLD_PAGES):
            is_there = any((folder / address.removeprefix(prefix + '/')).is_file() for prefix, folder in folders.items() if address.startswith(prefix + '/'))
            return None if is_there else 'no such file'
        if address in BY_PLUGINS or any(_fits(address, page) for page in pages):
            return None
        if not address.startswith(API) and address not in OUTSIDE:
            return 'not in the API'
        return None if any(method in ('', route.method) and _fits(address, route.resource.canonical) for route in routes) else 'no route'
    return _find_fault


async def test_every_address_leads_to_something(find_fault):
    found = {(name, *address) for name, text in _sources().items() for address in _find_addresses(text)}
    assert {address: fault for address in sorted(found) if (fault := find_fault(*address[1:]))} == {}
    # As many as today. Lower it only with a reason.
    assert len([address for *_, address in found if address.startswith(API)]) >= 63
    assert {*OUTSIDE, *BY_PLUGINS} <= {address for *_, address in found}


@pytest.mark.parametrize('code, fault', [
    *((code % address, fault) for code in (
        '$api.get("%s")', "$api.get('%s', {})", '$api\n  .get(\n    `%s`,\n    x)', 'fetch("%s")', 'a(href="%s")', '''a(:href="'%s'")''', '`${window.location.origin}%s`', '`${x({ y })}%s`',
        'const address = "%s?a=${b}";', '`%s?file=${encodeURIComponent(name)}`', "url('%s#a')", 'open("%s" + name)')
      for address, fault in (
        ('/api/rest', 'not in the API'), ('/api/agents', 'not in the API'), ('/file/download_exfil', 'not in the API'), ('/plugin/access/executor', 'not in the API'),
        ('/plugin/${name}/x', 'not in the API'), ('/api/v2/agent', 'no route'), ('/api/v2/schedules/${id}/x', 'no route'), ('/api/v2/exfil_files', None),
        ('/api/v2/exfil_files/${path}', None), ('/plugin/${name}/gui', None), ('/api/docs', None))),
    ('$api.get("api/rest")', 'not in the API'), ('fetch("file/download_exfil")', 'not in the API'), ('$api.delete("/api/v2/agents")', 'no route'), ('$api.delete("/api/v2/agents/x")', None),
    ('img(src="/src/assets/none.png")', 'no such file'), ('"/gui/js/none.js"', 'no such file'), ('"/gui/js/core.js"', None), ('push("/operations")', None), ('push("/operation")', 'not in the API'),
])
async def test_what_it_says_about(find_fault, code, fault):
    addresses = _find_addresses(code)
    assert len(addresses) == 1 and find_fault(*addresses.pop()) == fault
