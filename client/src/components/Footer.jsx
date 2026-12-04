export default function Footer() {
  return (
    <footer className="footer">
      <div className="container row-between">
        <span>© {new Date().getFullYear()} Community4You. Ideas from forem/forem and LemmyNet/lemmy.</span>
        <span className="faint">Photos: Pexels</span>
      </div>
    </footer>
  );
}
