# gta-housing-explorer

## GTA Housing Explorer (D3)

This is a vanilla JavaScript + D3 visualization (no build tooling) that lets you:

- **Beeswarm** main chart: categorical `bedrooms` or `bathrooms` on X, price (millions CAD) on Y; D3 `forceSimulation` spreads points horizontally within each band to reduce overlap (size ≈ `price_per_room`)
- Sidebar regions default to the **five municipalities with the most listings** (still capped at five for charts); change anytime
- **Listing matcher** (bottom of page): filter by CAD price range, optional region checkboxes (none checked = all regions), and bedroom/bathroom bounds; results table (capped at 400 rows per search)
- Hover for a tooltip (address, price, bedrooms, bathrooms, price per room)
- Click a property to highlight it and fade other points
- Click "Highlight Top 10%" to emphasize the most expensive 10% of listings

Data:

- Source Excel: `clean_combined_toronto_property_data.xlsx`
- Exported CSV used by the app: `data/gta_housing.csv`
- Derived attribute computed in the browser: `price_per_room = price / (bedrooms + bathrooms)`

## GitHub Pages deployment

1. Push the `gta-housing-explorer/` folder to GitHub.
2. In your repository settings, set **Pages** to:
  - Source: **Deploy from a branch**
  - Branch: `main` (or your default)
  - Folder: `/ (root)`
3. Ensure `index.html` is at the repository root and that `app.js`, `style.css`, and `data/` are deployed together.

