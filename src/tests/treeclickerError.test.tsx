import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import TreeclickerError from '@/app/treeclicker/error';
import { COMPANY } from '@/lib/company';

const path = vi.hoisted(() => ({ value: '/treeclicker/privacy' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.value }));

describe('the error page', () => {
    it('says the text is not available on a legal page', () => {
        path.value = '/treeclicker/privacy';
        render(<TreeclickerError />);
        expect(screen.getByText(/The text is not available right now/)).toBeInTheDocument();
        expect(within(screen.getByRole('main')).getByRole('link', { name: COMPANY.email })).toBeInTheDocument();
    });

    it('says deleting is not available on the delete page', () => {
        path.value = '/treeclicker/delete-account';
        render(<TreeclickerError />);
        expect(screen.getByText(/Deleting is not available right now/)).toBeInTheDocument();
        expect(within(screen.getByRole('main')).getByRole('link', { name: COMPANY.email })).toBeInTheDocument();
    });
});
