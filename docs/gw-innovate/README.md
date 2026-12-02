# GW INNOVATE open-source platform preparation

This directory contains a verified preparation blueprint for integrating selected open-source platforms without replacing the existing USMAN AND UMAR application work.

- [Repository baseline audit](./01-repository-baseline.md)
- [Candidate, license, security, maturity and build/test audit](./02-candidate-audit.md)
- [15-system mapping and integration architecture](./03-feature-mapping-and-architecture.md)
- [Roadmap, risk register and approval decisions](./04-roadmap-risk-and-decisions.md)

## Scope and evidence rule

The work records repository/source evidence, exact inspected commits, licenses, clone/inspection dates, actual commands run and known unknowns. Repository CI definitions are not treated as successful runs unless a result was observed. Candidate source clones were kept outside this repository and are not committed.

This branch contains documentation only. It does not merge or close PR #1, modify feature branches, replace application files, publish a release or deploy a service.

## Portfolio conclusion

The candidates are complementary. Select exactly one financial master—ERPNext or Dolibarr after a requirements/localization pilot. Use OpenProject for project accountability and execution. Use Leihs for equipment and lending/resource pools. Consider OpenBusinessERP only as a beta alternative after deeper validation. Treat HexProcure as a bounded single-organization component candidate. Keep Inovex and StockYard as prototypes/reference designs, not production authorities.
