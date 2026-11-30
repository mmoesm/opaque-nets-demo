# Keep the Lights On: the OPAQUE-Nets demo

The dashboard of the OPAQUE-Nets demo *Keep the Lights On*. It is a static web page that replays precomputed runs of OPAQUE-Nets and Gurobi on the European grid. Nothing is solved live.

## License

- Code (`index.html`, `css/`, `js/`): [Apache License 2.0](LICENSE).
- `vendor/deck.gl-9.0.38.min.js`: [deck.gl](https://deck.gl), MIT (`vendor/LICENSE-deck.gl.txt`).
- `vendor/fonts/`: Inter and JetBrains Mono, SIL Open Font License 1.1 (`vendor/fonts/LICENSE-*.txt`).
- `data/`: derived from the transmission grid of [PyPSA-Eur](https://github.com/PyPSA/pypsa-eur) (© [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0), its power plants ([powerplantmatching](https://github.com/PyPSA/powerplantmatching), CC BY 4.0), demand, wind and solar data and forecasts for 2023 from the [ENTSO-E Transparency Platform](https://transparency.entsoe.eu) (source: ENTSO-E), and [Natural Earth](https://www.naturalearthdata.com) (public domain). We make `data/` available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
