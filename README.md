# MITRE Caldera Plugin: Magma
The UI/UX Vue.js framework of Caldera v5.

## Dependencies
* NodeJS (v20.19+ recommended)
* Caldera (v5.0.0+)

## Installation
If you are going to run Magma without developing on it, all you have to do is run Caldera with an extra flag once. To do so:

In the Caldera directory:
1. Run `python3 server.py --build`.

The `--build` flag automatically installs any dependencies, bundles the Vue frontend into a `dist` directory, and is served by the Caldera server.
You will only have to use the `--build` flag again if you add any plugins.

### Development
To serve up the UI in a development environment (with hot-reloading, etc.), do

In the magma directory:
1. Run `npm install`.
2. Run `npm run build`

In the Caldera directory:
1. Run `python3 server.py --uidev localhost`.

You can reach the UI in your browser at [http://localhost:3000](http://localhost:3000)

Its pages ask the Caldera server at `http://127.0.0.1:8888` for their data. If your server has another address, name it at the start: `CALDERA_URL=http://<address>:<port> python3 server.py --uidev localhost`.

### Code Quality
Currently Linting is done manually by the developer. To do so:

1. Run `npm run lint`.

In order to run linting with it automatically formatting issues:

1. Run `npm run lintfix`.

### Testing
Magma uses [Vitest](https://vitest.dev/) as its frontend testing framework. It reads the same `vite.config.js` as the build. Its tests are located at the `src/tests` directory.

1. Run `npm test` to run all tests.

The addresses that the pages use are compared with the routes of Caldera. This test is in the `tests` directory and needs the Python packages of Caldera, so it runs from the Caldera folder:

1. Run `python -m pytest --asyncio-mode=auto plugins/magma/tests`.

Each vue component is tested for accessibility in their respected file. This is done using a custom matcher, [jest-axe](https://github.com/nickcolley/jest-axe), which also works in Vitest. Jest-axe adheres to
[axe-core rules](https://github.com/dequelabs/axe-core/blob/master/doc/rule-descriptions.md). Each one of these rules can be modified or disabled when calling the axe function.
Pages with known accessibility faults are marked with `test.fails`: the test reports an error once the page is fixed, so the mark can be removed.

1. Run `npm test -- -t accessibility` to run only accessibility tests.
