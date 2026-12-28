import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { LeadStatus } from '../types/app.ts';
import { LEAD_STATUS_LABELS } from '../types/app.ts';

interface AddBusinessModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function AddBusinessModal({
  open,
  onClose,
  onCreated,
}: AddBusinessModalProps) {
  const [businessName, setBusinessName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [industry, setIndustry] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [city, setCity] = useState('');
  const [provinceState, setProvinceState] = useState('');
  const [country, setCountry] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('new');
  const [streetAddress, setStreetAddress] = useState('');
  const [barangayDistrict, setBarangayDistrict] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [cmsOrTech, setCmsOrTech] = useState('');
  const [businessStatus, setBusinessStatus] = useState('active');
  const [rating, setRating] = useState('');
  const [reviewCount, setReviewCount] = useState('');
  const [description, setDescription] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const resetForm = () => {
    setBusinessName('');
    setBranchName('');
    setIndustry('');
    setFullAddress('');
    setCity('');
    setProvinceState('');
    setCountry('');
    setPostalCode('');
    setEmail('');
    setPhone('');
    setWebsite('');
    setFacebookUrl('');
    setSourceUrl('');
    setLeadStatus('new');
    setStreetAddress('');
    setBarangayDistrict('');
    setMunicipality('');
    setCmsOrTech('');
    setBusinessStatus('active');
    setRating('');
    setReviewCount('');
    setDescription('');
    setShowMore(false);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!businessName.trim()) {
      setError('Business name is required.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const response = await authFetch('/api/businesses', {
        method: 'POST',
        body: JSON.stringify({
          businessName: businessName.trim(),
          branchName: branchName.trim() || null,
          industry: industry.trim() || null,
          businessStatus,
          description: description.trim() || null,
          rating: rating.trim() ? Number(rating) : null,
          reviewCount: reviewCount.trim() ? Number(reviewCount) : null,
          fullAddress: fullAddress.trim() || null,
          streetAddress: streetAddress.trim() || null,
          barangayDistrict: barangayDistrict.trim() || null,
          municipality: municipality.trim() || null,
          city: city.trim() || null,
          provinceState: provinceState.trim() || null,
          country: country.trim() || null,
          postalCode: postalCode.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          website: website.trim() || null,
          cmsOrTech: cmsOrTech.trim() || null,
          facebookUrl: facebookUrl.trim() || null,
          sourceUrl: sourceUrl.trim() || null,
          sourceName: 'Manual Entry',
          leadStatus,
          saveAsLead: true,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || 'Could not save business record.');
        return;
      }
      resetForm();
      onCreated();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save business record.',
      );
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:focus:ring-[#14B8A6]/40 focus:border-[#0F766E] dark:focus:border-[#14B8A6]';
  const labelClass = 'block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-business-title"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div>
            <h2
              id="add-business-title"
              className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50"
            >
              Add Business Record
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Leave unavailable fields blank so they stay flagged as not found.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3.5 py-2.5">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="biz-name" className={labelClass}>
                Business name *
              </label>
              <input
                id="biz-name"
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. ABC Construction"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-branch" className={labelClass}>
                Branch name (optional)
              </label>
              <input
                id="biz-branch"
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="e.g. Lucena Branch"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="biz-industry" className={labelClass}>
                Industry / category
              </label>
              <input
                id="biz-industry"
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. Construction"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-status" className={labelClass}>
                Lead status
              </label>
              <select
                id="biz-status"
                value={leadStatus}
                onChange={(e) => setLeadStatus(e.target.value as LeadStatus)}
                className={inputClass}
              >
                {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {LEAD_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="biz-address" className={labelClass}>
              Full street address
            </label>
            <input
              id="biz-address"
              type="text"
              value={fullAddress}
              onChange={(e) => setFullAddress(e.target.value)}
              placeholder="Street, Barangay / District"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="biz-city" className={labelClass}>
                City
              </label>
              <input
                id="biz-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Lucena"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-province" className={labelClass}>
                Province / State
              </label>
              <input
                id="biz-province"
                type="text"
                value={provinceState}
                onChange={(e) => setProvinceState(e.target.value)}
                placeholder="Quezon"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-country" className={labelClass}>
                Country
              </label>
              <input
                id="biz-country"
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Philippines"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-postal" className={labelClass}>
                Postal code
              </label>
              <input
                id="biz-postal"
                type="text"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="4301"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="biz-email" className={labelClass}>
                Email address
              </label>
              <input
                id="biz-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-phone" className={labelClass}>
                Phone number
              </label>
              <input
                id="biz-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+63 912 345 6789"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="biz-website" className={labelClass}>
                Website URL
              </label>
              <input
                id="biz-website"
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="biz-facebook" className={labelClass}>
                Facebook / Social URL
              </label>
              <input
                id="biz-facebook"
                type="text"
                value={facebookUrl}
                onChange={(e) => setFacebookUrl(e.target.value)}
                placeholder="https://facebook.com/..."
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label htmlFor="biz-source" className={labelClass}>
              Source URL (optional)
            </label>
            <input
              id="biz-source"
              type="text"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="Where this business information was found"
              className={inputClass}
            />
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowMore((m) => !m)}
              className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
            >
              {showMore
                ? 'Hide additional fields'
                : 'Add barangay, municipality, CMS, rating, or notes'}
            </button>
          </div>

          {showMore && (
            <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="biz-street" className={labelClass}>
                    Street address
                  </label>
                  <input
                    id="biz-street"
                    type="text"
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="e.g. 42 Quezon Ave"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="biz-barangay" className={labelClass}>
                    Barangay / District
                  </label>
                  <input
                    id="biz-barangay"
                    type="text"
                    value={barangayDistrict}
                    onChange={(e) => setBarangayDistrict(e.target.value)}
                    placeholder="e.g. Ibabang Dupay"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="biz-municipality" className={labelClass}>
                    Municipality
                  </label>
                  <input
                    id="biz-municipality"
                    type="text"
                    value={municipality}
                    onChange={(e) => setMunicipality(e.target.value)}
                    placeholder="e.g. Sariaya"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="biz-biz-status" className={labelClass}>
                    Business status
                  </label>
                  <select
                    id="biz-biz-status"
                    value={businessStatus}
                    onChange={(e) => setBusinessStatus(e.target.value)}
                    className={inputClass}
                  >
                    <option value="active">Active</option>
                    <option value="temporarily_closed">Temporarily closed</option>
                    <option value="permanently_closed">Permanently closed</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="biz-cms" className={labelClass}>
                    Website CMS / Tech
                  </label>
                  <input
                    id="biz-cms"
                    type="text"
                    value={cmsOrTech}
                    onChange={(e) => setCmsOrTech(e.target.value)}
                    placeholder="e.g. WordPress"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="biz-rating" className={labelClass}>
                    Rating (0–5)
                  </label>
                  <input
                    id="biz-rating"
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    placeholder="4.5"
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="biz-reviews" className={labelClass}>
                    Review count
                  </label>
                  <input
                    id="biz-reviews"
                    type="number"
                    min="0"
                    value={reviewCount}
                    onChange={(e) => setReviewCount(e.target.value)}
                    placeholder="28"
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="biz-desc" className={labelClass}>
                  Description
                </label>
                <textarea
                  id="biz-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short public description of services or offerings"
                  className={inputClass}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Business'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
