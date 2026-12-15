import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

// SVG icons for various social media networks
const getSocialIcon = (platform) => {
  const p = (platform || '').toLowerCase();
  if (p.includes('facebook')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" clipRule="evenodd" />
      </svg>
    );
  }
  if (p.includes('twitter') || p.includes('x')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }
  if (p.includes('instagram')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M12.315 2c2.43 0 2.784.013 3.808.06 1.064.049 1.791.218 2.427.465a4.902 4.902 0 011.772 1.153 4.902 4.902 0 011.153 1.772c.247.636.416 1.363.465 2.427.048 1.067.06 1.407.06 4.123v.08c0 2.643-.012 2.987-.06 4.043-.049 1.064-.218 1.791-.465 2.427a4.902 4.902 0 01-1.153 1.772 4.902 4.902 0 01-1.772 1.153c-.636.247-1.363.416-2.427.465-1.067.048-1.407.06-4.123.06h-.08c-2.643 0-2.987-.012-4.043-.06-1.064-.049-1.791-.218-2.427-.465a4.902 4.902 0 01-1.772-1.153 4.902 4.902 0 01-1.153-1.772c-.247-.636-.416-1.363-.465-2.427-.047-1.024-.06-1.379-.06-3.808v-.63c0-2.43.013-2.784.06-3.808.049-1.064.218-1.791.465-2.427a4.902 4.902 0 011.153-1.772A4.902 4.902 0 015.45 2.525c.636-.247 1.363-.416 2.427-.465C8.901 2.013 9.256 2 11.685 2h.63zm-.081 1.802h-.468c-2.456 0-2.784.011-3.807.058-.975.045-1.504.207-1.857.344-.467.182-.8.398-1.15.748-.35.35-.566.683-.748 1.15-.137.353-.3.882-.344 1.857-.047 1.023-.058 1.351-.058 3.807v.468c0 2.456.011 2.784.058 3.807.045.975.207 1.504.344 1.857.182.466.399.8.748 1.15.35.35.683.566 1.15.748.353.137.882.3 1.857.344 1.054.048 1.37.058 4.041.058h.08c2.597 0 2.917-.01 3.96-.058.976-.045 1.505-.207 1.858-.344.466-.182.8-.398 1.15-.748.35-.35.566-.683.748-1.15.137-.353.3-.882.344-1.857.048-1.055.058-1.37.058-4.041v-.08c0-2.597-.01-2.917-.058-3.96-.045-.976-.207-1.505-.344-1.858a3.097 3.097 0 00-.748-1.15 3.098 3.098 0 00-1.15-.748c-.353-.137-.882-.3-1.857-.344-1.023-.047-1.351-.058-3.807-.058zM12 6.865a5.135 5.135 0 110 10.27 5.135 5.135 0 010-10.27zm0 1.802a3.333 3.333 0 100 6.666 3.333 3.333 0 000-6.666zm5.338-3.205a1.2 1.2 0 110 2.4 1.2 1.2 0 010-2.4z" clipRule="evenodd" />
      </svg>
    );
  }
  if (p.includes('linkedin')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" clipRule="evenodd" />
      </svg>
    );
  }
  if (p.includes('youtube')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M19.615 3.184c-3.604-.246-11.631-.245-15.23 0-3.897.266-4.356 2.62-4.385 8.816.029 6.185.484 8.549 4.385 8.816 3.6.245 11.626.246 15.23 0 3.897-.266 4.356-2.62 4.385-8.816-.029-6.185-.484-8.549-4.385-8.816zm-10.615 12.816v-8l8 3.993-8 4.007z" clipRule="evenodd" />
      </svg>
    );
  }
  if (p.includes('github')) {
    return (
      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
      </svg>
    );
  }
  // Generic Web Globe Icon
  return (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
    </svg>
  );
};

const Footer = () => {
  const [footerConfig, setFooterConfig] = useState({
    companyName: 'sahijob.com',
    logoText: 'sahijob',
    description: 'Discover opportunities that align with your passion and expertise. Connecting top talent with premier companies worldwide.',
    phone: '+1 (555) 234-5678',
    email: 'contact@sahijob.com',
    copyright: '© 2026 sahijob.com. All rights reserved.',
    socialLinks: []
  });
  const [columns, setColumns] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchFooterData = async () => {
      try {
        // Fetch Footer Configuration
        const configPromise = fetch(`${API_URL}/api/footer`)
          .then(res => res.ok ? res.json() : null)
          .catch(() => null);

        // Fetch Published Static Pages
        const pagesPromise = fetch(`${API_URL}/api/pages?status=Published`)
          .then(res => res.ok ? res.json() : [])
          .catch(() => []);

        const [configData, pagesData] = await Promise.all([configPromise, pagesPromise]);

        if (configData) {
          setFooterConfig(prev => ({
            ...prev,
            ...configData
          }));
        }

        if (Array.isArray(pagesData) && pagesData.length > 0) {
          const grouped = pagesData.reduce((acc, page) => {
            const col = page.footer || 'Information';
            if (!acc[col]) {
              acc[col] = [];
            }
            acc[col].push(page);
            return acc;
          }, {});
          setColumns(grouped);
        } else {
          // Fallback static links if no pages published yet
          setColumns({
            'Company': [
              { title: 'About Us', slug: '/page/about-us' },
              { title: 'Careers', slug: '/page/careers' },
            ],
            'Services': [
              { title: 'Job Search', slug: '/page/job-search' },
              { title: 'Employer Solutions', slug: '/page/employer-solutions' },
            ],
            'Support': [
              { title: 'Help Center', slug: '/page/help-center' },
              { title: 'Contact Us', slug: '/page/contact-us' },
            ],
            'Legal': [
              { title: 'Privacy Policy', slug: '/page/privacy-policy' },
              { title: 'Terms of Service', slug: '/page/terms-of-service' },
            ]
          });
        }
      } catch (error) {
        console.error('Failed to fetch footer data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchFooterData();
  }, []);

  const activeSocialLinks = (footerConfig.socialLinks || []).filter(link => link.isActive);

  const footerLogoCustomConfig =
    footerConfig.footerLogo?.type === 'image' && footerConfig.footerLogo?.imageUrl
      ? {
          type: 'image',
          imageUrl: footerConfig.footerLogo.imageUrl,
          altText: footerConfig.footerLogo.altText || footerConfig.companyName || 'sahijob.com',
          height: footerConfig.footerLogo.height || 34,
        }
      : footerConfig.footerLogo?.type === 'text'
        ? {
            type: 'text',
            text: footerConfig.footerLogo.text || footerConfig.logoText || 'sahijob',
            accentText: footerConfig.footerLogo.accentText !== undefined ? footerConfig.footerLogo.accentText : '.com',
          }
        : undefined;

  return (
    <footer className="w-full bg-white text-gray-600 font-sans border-t border-gray-200 pt-10 sm:pt-16 pb-8 sm:pb-12 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-12">
        {/* Main Footer Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 pb-10 sm:pb-14 border-b border-gray-200">
          
          {/* Brand & Social Section */}
          <div className="lg:col-span-4 space-y-4 sm:space-y-6">
            <Link to="/" onClick={() => window.scrollTo(0, 0)} className="inline-block group">
              <BrandLogo className="text-2xl sm:text-3xl" defaultHeight={34} customConfig={footerLogoCustomConfig} />
            </Link>

            <p className="text-sm text-gray-600 leading-relaxed max-w-sm">
              {footerConfig.description}
            </p>

            {/* Contact Details */}
            <div className="space-y-2 text-xs text-gray-600">
              {footerConfig.email && (
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800">Email:</span>
                  <a href={`mailto:${footerConfig.email}`} className="hover:text-emerald-600 transition-colors">
                    {footerConfig.email}
                  </a>
                </div>
              )}
              {footerConfig.phone && (
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800">Phone:</span>
                  <a href={`tel:${footerConfig.phone}`} className="hover:text-emerald-600 transition-colors">
                    {footerConfig.phone}
                  </a>
                </div>
              )}
            </div>

            {/* Social Media Links */}
            {activeSocialLinks.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3">Follow Us</p>
                <div className="flex items-center gap-3">
                  {activeSocialLinks.map((item, idx) => (
                    <a
                      key={idx}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-9 h-9 rounded-xl bg-gray-50 text-gray-600 hover:text-emerald-600 hover:bg-emerald-50 flex items-center justify-center transition-all duration-200 hover:-translate-y-0.5 border border-gray-200 shadow-sm"
                      title={item.platform}
                      aria-label={item.platform}
                    >
                      {getSocialIcon(item.platform)}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Footer Columns Section */}
          <div className="lg:col-span-8">
            {(() => {
              const columnOrder = footerConfig.columnOrder || ['Company', 'Services', 'Support', 'Legal'];
              const orderedEntries = [];
              
              // Add columns in configured order
              columnOrder.forEach(colName => {
                if (columns[colName] && columns[colName].length > 0) {
                  orderedEntries.push([colName, columns[colName]]);
                }
              });

              // Add any other dynamic columns not explicitly in order
              Object.entries(columns).forEach(([colName, pages]) => {
                if (!columnOrder.includes(colName) && pages.length > 0) {
                  orderedEntries.push([colName, pages]);
                }
              });

              const colCount = orderedEntries.length;
              const gridColsClass = colCount <= 2 
                ? 'grid-cols-2' 
                : colCount === 3 
                  ? 'grid-cols-2 sm:grid-cols-3' 
                  : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4';

              return (
                <div className={`grid ${gridColsClass} gap-6 sm:gap-8 lg:gap-12`}>
                  {orderedEntries.map(([columnName, pages]) => (
                    <div key={columnName} className="space-y-3 sm:space-y-4">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-emerald-600">
                        {columnName}
                      </h3>
                      <ul className="space-y-2 sm:space-y-2.5">
                        {pages.map((page, idx) => (
                          <li key={page._id || page.id || idx}>
                            <Link
                              to={page.slug.startsWith('/') ? page.slug : `/${page.slug}`}
                              onClick={() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })}
                              className="text-sm text-gray-600 hover:text-emerald-600 hover:translate-x-1 inline-block transition-all duration-150 font-medium"
                            >
                              {page.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

        </div>

        {/* Bottom Bar: Copyright */}
        <div className="pt-6 sm:pt-8 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 text-xs text-gray-500 text-center sm:text-left">
          <p>{footerConfig.copyright || `© ${new Date().getFullYear()} sahijob.com. All rights reserved.`}</p>
        </div>

      </div>
    </footer>
  );
};

export default Footer;