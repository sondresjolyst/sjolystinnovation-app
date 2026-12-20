import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import Footer from '@/components/Footer';
import sitemap from '@/app/sitemap';
import DeletePage, { metadata } from '@/app/treeclicker/delete-account/page';
import { COMPANY } from '@/lib/company';

const API = 'https://api.example.test';

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('footer links', () => {
    it('lists the Tree Clicker pages when the API address is set', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', API);
        render(<Footer />);

        expect(screen.getByText('Tree Clicker')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/treeclicker/privacy');
        expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/treeclicker/terms');
        expect(screen.getByRole('link', { name: 'Delete account' })).toHaveAttribute('href', '/treeclicker/delete-account');
    });

    it('leaves them out when the API address is empty', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', '');
        render(<Footer />);

        expect(screen.queryByText('Tree Clicker')).toBeNull();
        expect(screen.queryByRole('link', { name: 'Delete account' })).toBeNull();
    });
});

describe('sitemap', () => {
    it('adds the three pages when the API address is set', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', API);
        const urls = sitemap().map(entry => entry.url);

        expect(urls).toContain(`${COMPANY.url}/treeclicker/privacy`);
        expect(urls).toContain(`${COMPANY.url}/treeclicker/terms`);
        expect(urls).toContain(`${COMPANY.url}/treeclicker/delete-account`);
    });

    it('keeps only the front page when it is empty', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', '');
        expect(sitemap()).toHaveLength(1);
    });
});

describe('delete account page', () => {
    it('names the game and the company and links to the privacy policy', () => {
        vi.stubEnv('NEXT_PUBLIC_API_URL', API);
        render(<DeletePage />);

        expect(screen.getByRole('main')).toHaveAttribute('lang', 'en');
        expect(screen.getByRole('heading', { level: 1, name: 'Delete your Tree Clicker account' })).toBeInTheDocument();
        expect(screen.getByText(`Tree Clicker is a game by ${COMPANY.legalName}.`)).toBeInTheDocument();
        expect(screen.getByText(/This deletes your account and your cloud save at once/)).toBeInTheDocument();
        expect(screen.getByText(/The game save on your phone stays on your phone/)).toBeInTheDocument();
        expect(screen.getByText(/We keep proof of the terms you accepted for 3 years/)).toBeInTheDocument();
        expect(screen.getByText(/A purchase record stays for up to 13 months after the purchase/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute('href', '/treeclicker/privacy');
        expect(screen.getByText(/forgot your password/i)).toHaveTextContent('select the profile picture at the top, then "Sign in", then "Forgot password"');
    });

    it('has English metadata and a canonical address', () => {
        expect(metadata.title).toBe('Delete your Tree Clicker account');
        expect(metadata.alternates?.canonical).toBe('/treeclicker/delete-account');
    });
});
