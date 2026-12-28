# Caldera Plugin: Magma
The UI/UX Vue.js framework of Caldera v5.

## Dependencies
* Node.js 22.12 or later. Node.js 26 LTS is recommended.
* Caldera, in the version that comes with this version of Magma

## Installation
If you are going to run Magma without developing on it, all you have to do is run Caldera with an extra flag once. To do so:

In the Caldera directory:
1. Run `python3 server.py --build`.

The `--build` flag automatically installs any dependencies, bundles the Vue frontend into a `dist` directory, and is served by the Caldera server.
Use the `--build` flag again after you update Caldera, add a plugin or change the UI.

### Development
To serve up the UI in a development environment (with hot-reloading, etc.), do

In the magma directory:
1. Run `npm install`.
2. Run `npm run build`

In the Caldera directory:
1. Run `python3 server.py --uidev localhost`.

You can reach the UI in your browser at [http://localhost:3000](http://localhost:3000)

The pages get their data from the Caldera server at `http://127.0.0.1:8888`. To use another address, name it at the start: `CALDERA_URL=http://<address>:<port> python3 server.py --uidev localhost`.

### Testing
Magma uses [Vitest](https://vitest.dev/) as its frontend testing framework. It reads the same `vite.config.js` as the build. Its tests are located at the `src/tests` directory.

1. Run `npm test` to run all tests.

The test in the `tests` directory compares the addresses that the pages use with the routes of Caldera. It uses the Python packages of Caldera. In the Caldera directory:

1. Run `python -m pytest --asyncio-mode=auto plugins/magma/tests`.

Each vue component is tested for accessibility in their respected file. This is done using a custom matcher, [jest-axe](https://github.com/nickcolley/jest-axe), which also works in Vitest. Jest-axe adheres to
[axe-core rules](https://github.com/dequelabs/axe-core/blob/master/doc/rule-descriptions.md). Each one of these rules can be modified or disabled when calling the axe function.
Pages with known accessibility faults are marked with `test.fails`. Remove the mark when the page is fixed.

1. Run `npm test -- -t accessibility` to run only accessibility tests.
