# Hourwing Public Edge Gateway & HTTPS Deployment Guide

This guide documents deploying the Hourwing public portal (`/`), benchmark report (`/bench/`), native console (`/console/`), and external Grafana/Prometheus observability onto a lightweight Linux gateway host with HTTPS TLS termination.

## 1. Architecture Separation

- **Public Edge & Observer Host (e.g. 2 vCPU / 2 GiB RAM)**: Runs Nginx HTTPS/TLS termination, serves the static portal/bench/console UI, and hosts independent external Prometheus + Grafana (zero circular dependency with the database under test).
- **Storage & Query Cluster Host (e.g. 4 vCPU / 16 GiB RAM + SSD)**: Runs the 3-node RF=2 Hourwing storage cluster (`--role=storage`) plus stateless ingest/query gateways (`--role=gateway`).
- Connect the edge host to the cluster's read-only HTTP query and `/metrics` ports over a private VPC link or least-privilege encrypted SSH tunnel (`restrict,port-forwarding,permitopen=...`).

## 2. Firewall & DNS Setup

1. Allow inbound TCP `80` and `443` publicly; restrict SSH (`22`) to operator IPs only.
2. Point your domain `A` records (e.g. `hourwing.example.com` and `www.hourwing.example.com`) to the edge gateway's public IPv4 address.
3. Provision TLS certificates via Let's Encrypt (HTTP-01 or DNS-01) or your cloud SSL provider, and enable HTTP-to-HTTPS `301` redirection while preserving `/.well-known/acme-challenge/`.

## 3. Release and Rollback Ownership

The fixed-host publisher in this repository manages an existing private IPv4 listener on port 80, a numeric public Host, the mounted demo data disk, and its systemd benchmark service. Its rollback archive contains that HTTP configuration, the UI service drop-in, and the release path. Both activation and rollback inspect the effective Nginx configuration before switching. They require the managed IPv4 HTTP site and reject another configuration using the same UI releases or benchmark backend.

The public domain and port 443 belong to the gateway operator. Keep its certificate, SNI/Host routing, HTTP redirect, ACME challenge, and same-origin benchmark POST mapping together with its UI and backend release. Do not run the fixed-host activate, install, or rollback scripts there, or let Certbot rewrite the fixed-host configuration. A successful HTTP preview verifies only the preview listener.

## 4. HTTPS Acceptance

A gateway release and its rollback each need verification through the actual HTTPS domain. Check the portal, report, query UI, native console, benchmark status, exact same-origin JSON POST, and rejection of missing or foreign origins. Confirm the expected release bytes, certificate, renewal path, and HTTP redirect after each switch.
