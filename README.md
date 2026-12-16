# Night Shift Crew

A small team of AI agents, built on Omega (Future AGI), that works through a repository's open SonarQube issues overnight. Each fix is verified by the SonarQube quality gate before a pull request is opened, and a Morning Report summarizes what was done. Built for the WeMakeDevs Night Shift hackathon.

## Built with

- Tirion (Sonar's coding agent, main build tool)
- Omega (agent runtime)
- SonarQube Cloud (verification)
- Claude (writes task specs and reviews Tirion's changes)

## Status

Work in progress.
